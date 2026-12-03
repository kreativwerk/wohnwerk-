import Link from "next/link";
import { notFound } from "next/navigation";

import { auszugZuruecknehmen, createTenancy, deleteTenancy, deleteTenant, endTenancy, moveTenancy, updateTenancy, updateTenant } from "@/app/actions/tenants";
import { markChargePaid, reopenCharge } from "@/app/actions/accounting";
import { createContractForTenancy, toggleTenantFormer } from "@/app/actions/contracts";
import { addTenantNote, deleteTenantNote, kautionRueckzahlungZuruecknehmen, kautionZurueckgezahlt, toggleTenantNoteDone } from "@/app/actions/notizen";
import { AuszugKnopf, type AuszugNotiz } from "@/components/auszug-dialog";
import { BedPicker, ConfirmButton, Disclosure } from "@/components/interactive";
import { NachrichtDialog } from "@/components/nachricht-dialog";
import { BelegDatei } from "@/components/beleg-datei";
import { deleteMieterDokument, uploadMieterDokument } from "@/app/actions/mieterdokumente";
import { MIETER_DOKUMENT_ARTEN } from "@/lib/mieterdokumente";
import { ChargeBadge, ContractBadge, TenancyBadge } from "@/components/status";
import { Badge, Card, Flash, PageHeader, Table, Td, Th } from "@/components/ui";
import { prisma } from "@/lib/db";
import { bedOptions } from "@/lib/options";
import { centsToInput, STANDARD_KAUTION_CENTS } from "@/lib/money";
import { toDateInput } from "@/lib/dates";
import { requireAdmin } from "@/lib/auth";
import { guthabenJeMieter } from "@/lib/accounting";
import {
  KAUTION_GRUENDE,
  KAUTION_GRUND_NAME,
  KAUTION_SPRACHEN,
  KAUTION_SPRACHE_NAME,
  istKautionGrund,
  kautionText,
  kautionsSaldo,
  whatsappLink,
  type KautionAbzug,
} from "@/lib/mahnung";
import { getSettings } from "@/lib/settings";
import { oberflaeche, type Uebersetzen } from "@/lib/i18n";
import { postfachStatus } from "@/lib/postfach";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await prisma.tenant.findUnique({
    where: { id },
    select: { firstName: true, lastName: true },
  });
  return { title: tenant ? `${tenant.firstName} ${tenant.lastName}` : "Mieter" };
}

export default async function TenantDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; fehler?: string; konto?: string }>;
}) {
  const { t, datum, datumZeit, monat, geld } = await oberflaeche();
  const postfachBereit = (await postfachStatus()).eingerichtet;
  await requireAdmin();
  const { id } = await params;
  const flash = await searchParams;

  const tenant = await prisma.tenant.findUnique({
    where: { id },
    include: {
      tenancies: {
        include: {
          contract: true,
          bed: {
            include: {
              room: {
                include: {
                  property: { include: { templates: { where: { active: true }, select: { kind: true } } } },
                },
              },
            },
          },
          charges: {
            include: { allocations: { select: { amountCents: true } } },
            orderBy: [{ periodYear: "desc" }, { periodMonth: "desc" }],
          },
        },
        orderBy: { startDate: "desc" },
      },
      documents: { orderBy: { uploadedAt: "desc" } },
      notizen: { orderBy: { createdAt: "desc" } },
      reminders: { where: { kind: "KAUTION" }, orderBy: { sentAt: "desc" }, take: 1 },
    },
  });

  if (!tenant) notFound();

  const [beds, einstellungen, guthabenMap] = await Promise.all([bedOptions(), getSettings(), guthabenJeMieter([id])]);
  // Zu viel gezahlt: Eingaenge, die noch keine Forderung tilgen.
  const guthaben = guthabenMap.get(id) ?? 0;

  // Das laufende Mietverhaeltnis - das, was man beim Oeffnen wissen will.
  // Ein Entwurf zaehlt mit: das Bett ist damit schon vergeben, nur der
  // Vertrag noch nicht unterwegs.
  const aktuell =
    ["ACTIVE", "SENT", "DRAFT"]
      .map((status) => tenant.tenancies.find((ty) => ty.status === status))
      .find(Boolean) ?? null;
  // Ohne laufendes Mietverhaeltnis steht das Zuweisungsformular ganz oben.
  const formularOben = !aktuell && tenant.status !== "EHEMALIG";

  // --- Notizen und Kautionsabrechnung -----------------------------------
  // Abgerechnet wird das laufende Mietverhaeltnis, nach dem Auszug das
  // zuletzt beendete.
  const abrechnung = aktuell ?? tenant.tenancies.find((ty) => ty.status === "ENDED") ?? null;
  const offeneNotizen = tenant.notizen.filter((n) => !n.erledigt);
  const abzuege: KautionAbzug[] = offeneNotizen
    .filter((n) => istKautionGrund(n.grund) && (n.amountCents ?? 0) > 0)
    .map((n) => ({ grund: n.grund as KautionAbzug["grund"], text: n.text, cents: n.amountCents ?? 0 }));
  const kautionForderung = abrechnung?.charges.find((c) => c.kind === "DEPOSIT") ?? null;
  // Nur was wirklich eingegangen ist, kann verrechnet werden.
  const kautionGezahlt = !kautionForderung
    ? 0
    : kautionForderung.status === "PAID"
      ? kautionForderung.amountCents
      : kautionForderung.status === "WAIVED"
        ? 0
        : kautionForderung.allocations.reduce((s, a) => s + a.amountCents, 0);
  const offeneMieten = (abrechnung?.charges ?? [])
    .filter((c) => c.kind === "RENT" && (c.status === "OPEN" || c.status === "PARTIAL"))
    .map((c) => ({
      jahr: c.periodYear,
      monat: c.periodMonth,
      offenCents: c.amountCents - c.allocations.reduce((s, a) => s + a.amountCents, 0),
    }))
    .filter((c) => c.offenCents > 0);
  const saldo = kautionsSaldo({ kautionCents: kautionGezahlt, abzuege, offeneMieten, guthabenCents: guthaben });
  const kautionVarianten = abrechnung
    ? KAUTION_SPRACHEN.map((code) => {
        const text = kautionText(code, {
          vorname: tenant.firstName,
          kautionCents: kautionGezahlt,
          abzuege,
          offeneMieten,
          guthabenCents: guthaben,
          kontoinhaber: einstellungen.bankAccountHolder,
          iban: einstellungen.bankIban,
          bank: einstellungen.bankName,
        });
        return { code, sprache: KAUTION_SPRACHE_NAME[code], text, whatsapp: whatsappLink(tenant.phone, text) };
      })
    : [];
  const restText =
    saldo.restCents > 0
      ? t("Rückzahlung {betrag}", { betrag: geld(saldo.restCents) })
      : saldo.restCents < 0
        ? t("Nachzahlung {betrag}", { betrag: geld(-saldo.restCents) })
        : t("Kaution aufgebraucht");
  const auszugNotizen: AuszugNotiz[] = offeneNotizen.map((n) => ({
    id: n.id,
    text: n.text,
    grund: istKautionGrund(n.grund) ? KAUTION_GRUND_NAME[n.grund] : null,
    betrag: n.amountCents ? geld(n.amountCents) : null,
    datum: datum(n.createdAt),
  }));
  const letzteKautionsNachricht = tenant.reminders[0];

  // Nach dem Auszug mit offenen Abzuegen gehoert die Abrechnung nach oben,
  // nicht unter das Formular fuer ein neues Bett.
  const notizenOben = !aktuell && abzuege.length > 0;
  const notizKarte = (
    <>
      {/* --- Notizen -------------------------------------------------------
          Was beim Auszug zaehlt: Schaeden, fehlende Schluessel, Reinigung.
          Mit Grund und Betrag wird die Notiz zum Kautionsabzug - sie poppt
          beim Beenden auf und steht in der Abrechnungsnachricht. */}
      <Card
        id="notizen"
        className="mb-6 scroll-mt-4"
        title={t("Notizen")}
        description={
          abzuege.length > 0 || offeneMieten.length > 0 || guthaben > 0
            ? `${t("Kaution {betrag}", { betrag: geld(kautionGezahlt) })} · ${t("Abzüge {betrag}", { betrag: geld(saldo.abzugCents) })} · ${restText}`
            : t("Interne Notizen zum Bewohner. Mit Grund und Betrag werden sie beim Auszug von der Kaution abgezogen.")
        }
        actions={
          abrechnung ? (
            <NachrichtDialog
              tenantId={tenant.id}
              name={`${tenant.firstName} ${tenant.lastName}`}
              gesamt={geld(saldo.abzugCents)}
              gesamtCents={saldo.abzugCents}
              varianten={kautionVarianten}
              telefonFehlt={tenant.phone ? null : `/mieter/${tenant.id}#stammdaten`}
              email={tenant.email}
              emailMoeglich={postfachBereit}
              zuletzt={
                letzteKautionsNachricht
                  ? `${datumZeit(letzteKautionsNachricht.sentAt)} (${letzteKautionsNachricht.channel === "WHATSAPP" ? "WhatsApp" : letzteKautionsNachricht.channel === "EMAIL" ? "E-Mail" : t("kopiert")})`
                  : null
              }
              art="KAUTION"
              knopf={t("Kautionsabrechnung")}
              untertitel={`${t("Kaution {betrag}", { betrag: geld(kautionGezahlt) })} · ${t("Abzüge {betrag}", { betrag: geld(saldo.abzugCents) })} · ${restText}`}
            />
          ) : null
        }
      >
        {tenant.notizen.length > 0 && (
          <ul className="divide-y divide-ink-100 -mx-5 -mt-5 mb-4 border-b border-ink-200">
            {tenant.notizen.map((notiz) => {
              const grund = istKautionGrund(notiz.grund) ? notiz.grund : null;
              return (
                <li key={notiz.id} className={`flex flex-wrap items-start justify-between gap-3 px-5 py-3 ${notiz.erledigt ? "opacity-60" : ""}`}>
                  <div className="min-w-0 flex-1">
                    {grund && (
                      <p className="mb-0.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={notiz.erledigt ? "neutral" : "warning"}>
                          {t("Kautionsabzug")} · {t(KAUTION_GRUND_NAME[grund])}
                          {notiz.amountCents ? ` · ${geld(notiz.amountCents)}` : ""}
                        </Badge>
                        {notiz.erledigt && <Badge tone="success">{t("Verrechnet")}</Badge>}
                      </p>
                    )}
                    {notiz.text && <p className="whitespace-pre-line text-sm text-ink-900">{notiz.text}</p>}
                    <p className="mt-0.5 text-xs text-ink-500">
                      {datumZeit(notiz.createdAt)} · {notiz.author}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {grund && (
                      <form action={toggleTenantNoteDone}>
                        <input type="hidden" name="id" value={notiz.id} />
                        <button type="submit" className="btn btn-ghost btn-sm">
                          {notiz.erledigt ? t("Wieder offen") : t("Verrechnet")}
                        </button>
                      </form>
                    )}
                    <form action={deleteTenantNote}>
                      <input type="hidden" name="id" value={notiz.id} />
                      <ConfirmButton message={t("Notiz wirklich löschen?")} className="btn btn-ghost btn-sm text-rose-700">
                        {t("Löschen")}
                      </ConfirmButton>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Kaution zurueckgezahlt - abhaken mit Betrag und Tag. Vorschlag:
            gezahlte Kaution minus Abzuege und offene Mieten. */}
        {abrechnung && (kautionGezahlt > 0 || abrechnung.depositRefundedAt) && (
          <div className="mb-4 rounded-xl border border-ink-200 bg-ink-50 px-4 py-3">
            {abrechnung.depositRefundedAt ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-800">
                  <Badge tone="success">{t("Kaution zurückgezahlt")}</Badge>{" "}
                  {t("am {datum}: {betrag}", {
                    datum: datum(abrechnung.depositRefundedAt),
                    betrag: geld(abrechnung.depositRefundCents ?? 0),
                  })}
                </p>
                <form action={kautionRueckzahlungZuruecknehmen}>
                  <input type="hidden" name="tenancyId" value={abrechnung.id} />
                  <ConfirmButton message={t("Rückzahlung der Kaution wirklich zurücknehmen?")} className="btn btn-ghost btn-sm">
                    {t("Rückgängig")}
                  </ConfirmButton>
                </form>
              </div>
            ) : (
              <form action={kautionZurueckgezahlt} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="tenancyId" value={abrechnung.id} />
                <div className="w-36">
                  <label htmlFor="kaution-betrag">{t("Zurückgezahlt")}</label>
                  <input
                    id="kaution-betrag"
                    name="betrag"
                    inputMode="decimal"
                    defaultValue={centsToInput(Math.max(0, saldo.restCents))}
                  />
                </div>
                <div className="w-40">
                  <label htmlFor="kaution-datum">{t("Am")}</label>
                  <input id="kaution-datum" name="datum" type="date" defaultValue={toDateInput(new Date())} />
                </div>
                <button type="submit" className="btn btn-secondary">
                  {t("Kaution zurückgezahlt")}
                </button>
                <p className="w-full text-xs text-ink-500">
                  {t("Gezahlte Kaution {kaution}, Vorschlag nach Abzügen und offenen Mieten. Offene Abzüge werden dabei als verrechnet abgehakt.", { kaution: geld(kautionGezahlt) })}
                </p>
              </form>
            )}
          </div>
        )}

        <form action={addTenantNote} className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem_auto] sm:items-end">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <div className="sm:col-span-4">
            <label htmlFor="notiz-text">{t("Neue Notiz")}</label>
            <textarea id="notiz-text" name="text" rows={2} placeholder={t("z. B. Tür im Zimmer beschädigt, Schlüssel verloren …")} />
          </div>
          <div className="sm:col-span-1">
            <label htmlFor="notiz-grund">{t("Von der Kaution abziehen?")}</label>
            <select id="notiz-grund" name="grund" defaultValue="">
              <option value="">{t("Nein, nur Notiz")}</option>
              {KAUTION_GRUENDE.map((g) => (
                <option key={g} value={g}>
                  {t("Ja")} – {t(KAUTION_GRUND_NAME[g])}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="notiz-betrag">{t("Betrag")}</label>
            <input id="notiz-betrag" name="amountCents" inputMode="decimal" placeholder="0,00" />
          </div>
          <div className="sm:col-span-2 sm:justify-self-end">
            <button type="submit" className="btn btn-primary">
              {t("Notiz speichern")}
            </button>
          </div>
        </form>
      </Card>
    </>
  );

  const openTotal = tenant.tenancies
    .flatMap((tenancy) => tenancy.charges)
    .filter((charge) => charge.status === "OPEN" || charge.status === "PARTIAL")
    .reduce(
      (sum, charge) =>
        sum + charge.amountCents - charge.allocations.reduce((s, a) => s + a.amountCents, 0),
      0,
    );

  return (
    <>
      <PageHeader
        title={
          tenant.status === "EHEMALIG"
            ? `${tenant.firstName} ${tenant.lastName} (ehemalig)`
            : `${tenant.firstName} ${tenant.lastName}`
        }
        description={[tenant.email, tenant.phone, tenant.company].filter(Boolean).join(" · ")}
        breadcrumb={[
          { label: t("Mieter"), href: "/mieter" },
          { label: `${tenant.firstName} ${tenant.lastName}` },
        ]}
        actions={
          <>
            <form action={toggleTenantFormer}>
              <input type="hidden" name="tenantId" value={tenant.id} />
              <input type="hidden" name="back" value={`/mieter/${tenant.id}`} />
              <button type="submit" className="btn btn-secondary">
                {tenant.status === "EHEMALIG" ? t("Wieder aktiv setzen") : t("Als ehemalig markieren")}
              </button>
            </form>
            {postfachBereit ? (
              <>
                <Link href={`/postfach/neu?mieter=${tenant.id}`} className="btn btn-secondary">
                  {t("E-Mail schreiben")}
                </Link>
                <Link href={`/postfach?ansicht=alle&mieter=${tenant.id}`} className="btn btn-ghost">
                  {t("E-Mails")}
                </Link>
              </>
            ) : (
              <a href={`mailto:${tenant.email}`} className="btn btn-secondary">
                {t("E-Mail schreiben")}
              </a>
            )}
          </>
        }
      />

      <Flash ok={flash.ok} fehler={flash.fehler} />

      {notizenOben && notizKarte}

      {/* --- Unterkunft ------------------------------------------------------
          Ganz oben, weil es die erste Frage ist: Wo wohnt die Person? Ohne
          Bett steht hier gleich das Formular, statt versteckt weiter unten. */}
      <div className="mb-6">
        {aktuell ? (
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[0.72rem] font-semibold uppercase tracking-[0.06em] text-ink-500">
                  {t("Unterkunft")}
                </p>
                <p className="mt-1 text-[1.25rem] font-semibold leading-tight text-ink-900">
                  <Link href={`/objekte/${aktuell.bed.room.propertyId}`} className="hover:text-brand-700">
                    {aktuell.bed.room.property.name}
                  </Link>
                </p>
                <p className="mt-0.5 text-[0.95rem] text-ink-700">
                  {aktuell.bed.room.name} · {aktuell.bed.label}
                </p>
                <p className="mt-1 text-[0.8rem] text-ink-500">
                  {t("{betrag} / Monat", { betrag: geld(aktuell.monthlyRentCents) })} · {t("seit {datum}", { datum: datum(aktuell.startDate) })}
                  {aktuell.endDate && ` · ${t("bis {datum}", { datum: datum(aktuell.endDate) })}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <TenancyBadge status={aktuell.status} />
                {/* Die Bestaetigung fuer die Meldebehoerde - direkt hier, wo
                    man sie sucht, wenn der Mieter vor der Tuer steht. */}
                {aktuell.contract && (
                  <a
                    href={`/api/vertraege/${aktuell.contract.id}/wohnungsgeber`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    {t("Wohnungsgeberbestätigung (PDF)")}
                  </a>
                )}
                {aktuell.contract && (
                  <a
                    href={`/api/vertraege/${aktuell.contract.id}/zusatzblaetter`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    {t("Hausregeln & Mülltrennung (PDF)")}
                  </a>
                )}
                {aktuell.contract && (
                  <a
                    href={`/api/vertraege/${aktuell.contract.id}/zahlungen`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    {t("Zahlungsübersicht (PDF)")}
                  </a>
                )}
                <a href="#mietverhaeltnisse" className="btn btn-ghost btn-sm">
                  {t("Ändern")}
                </a>
              </div>
            </div>
          </Card>
        ) : !formularOben ? null : (
          <Card
            title={t("Bett zuweisen")}
            description={t("Diese Person hat noch keine Unterkunft. Objekt, Zimmer und Bett wählen – der Vertragsentwurf entsteht dabei.")}
          >
            <BettZuweisen tenantId={tenant.id} beds={beds} t={t} prefix="oben" />
          </Card>
        )}
      </div>

      {!notizenOben && notizKarte}

      {/* --- Mietverhaeltnisse -------------------------------------------- */}
      <Card
        id="mietverhaeltnisse"
        className="scroll-mt-4"
        title={t("Mietverhältnisse")}
        description={[
          openTotal > 0
            ? t("Offene Forderungen: {betrag}", { betrag: geld(openTotal) })
            : t("Alle fälligen Mieten sind ausgeglichen."),
          guthaben > 0 ? t("Guthaben: {betrag} zu viel gezahlt", { betrag: geld(guthaben) }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        {tenant.tenancies.length === 0 ? (
          <p className="text-sm text-ink-500">
            {t("Noch kein Bett zugewiesen. Weisen Sie unten eines zu, um den Vertrag zu erzeugen.")}
          </p>
        ) : (
          <ul className="space-y-4">
            {tenant.tenancies.map((tenancy) => {
              const openCharges = tenancy.charges.filter(
                (charge) => charge.status === "OPEN" || charge.status === "PARTIAL",
              );

              return (
                <li key={tenancy.id} className="rounded-lg border border-ink-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-ink-900">
                        <Link
                          href={`/objekte/${tenancy.bed.room.propertyId}`}
                          className="hover:text-brand-700"
                        >
                          {tenancy.bed.room.property.name}
                        </Link>
                        <span className="font-normal text-ink-500">
                          {" "}
                          · {tenancy.bed.room.name} · {tenancy.bed.label}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {datum(tenancy.startDate)} –{" "}
                        {tenancy.endDate ? datum(tenancy.endDate) : "unbefristet"} ·{" "}
                        {t("{betrag} / Monat · Verwendungszweck", { betrag: geld(tenancy.monthlyRentCents) })}{" "}
                        <span className="font-mono">{tenancy.reference}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <TenancyBadge status={tenancy.status} />
                      {tenancy.contract ? (
                        <>
                          <ContractBadge status={tenancy.contract.status} />
                          <a
                            href={`/api/vertraege/${tenancy.contract.id}/wohnungsgeber`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-ghost btn-sm"
                          >
                            {t("Wohnungsgeberbestätigung")}
                          </a>
                          <Link
                            href={`/vertraege/${tenancy.contract.id}`}
                            className="btn btn-secondary"
                          >
                            {t("Vertrag öffnen")}
                          </Link>
                        </>
                      ) : (
                        <Badge tone="danger">{t("Mietvertrag fehlt")}</Badge>
                      )}
                    </div>
                  </div>

                  {!tenancy.contract && (
                    <div className="mt-3 rounded-md bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                      <p>
                        {t("Zu diesem Mietverhältnis ist kein Mietvertrag hinterlegt. Liegt der unterschriebene Vertrag als Scan vor, ordnen Sie ihn in der")}{" "}
                        <Link href="/vertraege/ablage" className="font-semibold underline">
                          {t("Vertragsablage")}
                        </Link>{" "}
                        {t("zu – andernfalls legen Sie hier einen neuen Vertrag an.")}
                      </p>
                      <form action={createContractForTenancy} className="mt-2">
                        <input type="hidden" name="tenancyId" value={tenancy.id} />
                        <input type="hidden" name="back" value={`/mieter/${tenant.id}`} />
                        <button type="submit" className="btn btn-secondary btn-sm">
                          {t("Vertrag anlegen")}
                        </button>
                      </form>
                    </div>
                  )}

                  {openCharges.length > 0 && (
                    <div className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      {openCharges.length} offene Mietforderung(en):{" "}
                      {openCharges
                        .slice(0, 4)
                        .map((charge) => monat(charge.periodYear, charge.periodMonth))
                        .join(", ")}
                      {openCharges.length > 4 ? " …" : ""}
                    </div>
                  )}

                  <div className="mt-3 space-y-2">
                    <Disclosure summary={t("Mietverhältnis bearbeiten")}>
                      <form action={updateTenancy} className="grid gap-3 sm:grid-cols-3">
                        <input type="hidden" name="id" value={tenancy.id} />
                        <div>
                          <label htmlFor={`start-${tenancy.id}`}>{t("Mietbeginn")}</label>
                          <input
                            id={`start-${tenancy.id}`}
                            name="startDate"
                            type="date"
                            defaultValue={toDateInput(tenancy.startDate)}
                          />
                        </div>
                        <div>
                          <label htmlFor={`end-${tenancy.id}`}>{t("Mietende")}</label>
                          <input
                            id={`end-${tenancy.id}`}
                            name="endDate"
                            type="date"
                            defaultValue={toDateInput(tenancy.endDate)}
                          />
                        </div>
                        <div>
                          <label htmlFor={`billing-${tenancy.id}`}>{t("Fällig am")}</label>
                          <input
                            id={`billing-${tenancy.id}`}
                            name="billingDay"
                            type="number"
                            min={1}
                            max={28}
                            defaultValue={tenancy.billingDay}
                          />
                        </div>
                        <div>
                          <label htmlFor={`rent-${tenancy.id}`}>{t("Miete / Monat")}</label>
                          <input
                            id={`rent-${tenancy.id}`}
                            name="monthlyRentCents"
                            inputMode="decimal"
                            defaultValue={centsToInput(tenancy.monthlyRentCents)}
                          />
                        </div>
                        <div>
                          <label htmlFor={`util-${tenancy.id}`}>{t("davon Nebenkosten")}</label>
                          <input
                            id={`util-${tenancy.id}`}
                            name="utilitiesCents"
                            inputMode="decimal"
                            defaultValue={centsToInput(tenancy.utilitiesCents)}
                          />
                        </div>
                        <div>
                          <label htmlFor={`deposit-${tenancy.id}`}>{t("Kaution")}</label>
                          <input
                            id={`deposit-${tenancy.id}`}
                            name="depositCents"
                            inputMode="decimal"
                            defaultValue={centsToInput(tenancy.depositCents)}
                          />
                          <p className="field-hint">{t("0,00 = keine Kaution; eine offene Kautionsforderung wird dann entfernt")}</p>
                        </div>
                        <div className="sm:col-span-3">
                          <label htmlFor={`tnotes-${tenancy.id}`}>{t("Notiz")}</label>
                          <input
                            id={`tnotes-${tenancy.id}`}
                            name="notes"
                            defaultValue={tenancy.notes ?? ""}
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <button type="submit" className="btn btn-primary">
                            {t("Speichern")}
                          </button>
                        </div>
                      </form>
                    </Disclosure>

                    {/* Anderes Bett, gleiche Konditionen: nur der Schlafplatz
                        wechselt, Vertrag und Forderungen bleiben. */}
                    {tenancy.status !== "ENDED" && tenancy.status !== "CANCELLED" && (
                      <Disclosure summary={t("Bett wechseln")}>
                        <form action={moveTenancy} className="space-y-3">
                          <input type="hidden" name="id" value={tenancy.id} />
                          <p className="text-sm text-ink-600">
                            {t("Umzug in ein anderes Bett, auch in eine andere Wohnung. Beginn, Miete, Kaution, Vertrag und Forderungen bleiben unverändert.")}
                          </p>
                          <BedPicker beds={beds} required rentFieldId="" idPrefix={`wechsel-${tenancy.id}-`} />
                          <div className="w-48">
                            <label htmlFor={`umzug-${tenancy.id}`}>{t("Umzug zum")}</label>
                            <input id={`umzug-${tenancy.id}`} name="bettSeit" type="date" defaultValue={toDateInput(new Date())} />
                            <p className="field-hint">{t("Steht als Einzug in der Wohnungsgeberbestätigung.")}</p>
                          </div>
                          <button type="submit" className="btn btn-secondary">
                            {t("Umziehen")}
                          </button>
                        </form>
                      </Disclosure>
                    )}

                    {tenancy.status !== "ENDED" && tenancy.status !== "CANCELLED" && (
                      <Disclosure summary={t("Mietverhältnis beenden")}>
                        <form action={endTenancy} className="flex flex-wrap items-end gap-3">
                          <input type="hidden" name="id" value={tenancy.id} />
                          <div className="w-48">
                            <label htmlFor={`endat-${tenancy.id}`}>{t("Auszug am")}</label>
                            <input
                              id={`endat-${tenancy.id}`}
                              name="endDate"
                              type="date"
                              defaultValue={toDateInput(new Date())}
                            />
                          </div>
                          <AuszugKnopf
                            name={`${tenant.firstName} ${tenant.lastName}`}
                            notizen={auszugNotizen}
                            kaution={geld(kautionGezahlt)}
                            abzug={abzuege.length > 0 || offeneMieten.length > 0 || guthaben > 0 ? geld(saldo.abzugCents) : null}
                            rest={
                              abzuege.length > 0 || offeneMieten.length > 0 || guthaben > 0
                                ? { text: geld(Math.abs(saldo.restCents)), nachzahlung: saldo.restCents < 0 }
                                : null
                            }
                          />
                        </form>
                      </Disclosure>
                    )}

                    {/* Doch nicht ausgezogen: alles wieder auf laufend. */}
                    {(tenancy.status === "ENDED" || tenancy.endDate) && tenancy.status !== "CANCELLED" && (
                      <Disclosure summary={t("Auszug zurücknehmen – bleibt doch")}>
                        <form action={auszugZuruecknehmen} className="space-y-3">
                          <input type="hidden" name="id" value={tenancy.id} />
                          <p className="text-sm text-ink-600">
                            {t("Das Mietverhältnis läuft unbefristet weiter, Vertrag und Mieter werden wieder aktiv. Der gekürzte letzte Monat wird wieder voll berechnet, die Monate danach werden angelegt.")}
                          </p>
                          <ConfirmButton
                            className="btn btn-primary"
                            message={t("Auszug von {name} zurücknehmen? Das Mietverhältnis läuft dann unbefristet weiter.", { name: `${tenant.firstName} ${tenant.lastName}`.trim() })}
                          >
                            {t("Auszug zurücknehmen")}
                          </ConfirmButton>
                        </form>
                      </Disclosure>
                    )}

                    {/* Falsch platziert? Solange nichts unterschrieben und
                        nichts bezahlt ist, darf das Mietverhaeltnis weg. */}
                    {(tenancy.status === "DRAFT" || tenancy.status === "SENT") &&
                      tenancy.contract?.status !== "SIGNED" &&
                      !tenancy.charges.some((c) => c.status === "PAID" || c.allocations.length > 0) && (
                        <Disclosure summary={t("Mietverhältnis löschen")}>
                          <form action={deleteTenancy} className="flex flex-wrap items-center gap-3">
                            <input type="hidden" name="id" value={tenancy.id} />
                            <p className="text-sm text-ink-600">
                              {t("Für Versehen: falsches Bett oder falsche Person. Vertragsentwurf und offene Forderungen werden mit entfernt, das Bett ist danach wieder frei.")}
                            </p>
                            <ConfirmButton
                              message={t("Mietverhältnis {bett} wirklich löschen? Vertragsentwurf und Forderungen gehen mit.", { bett: `${tenancy.bed.room.name} · ${tenancy.bed.label}` })}
                              className="btn btn-danger"
                            >
                              {t("Löschen")}
                            </ConfirmButton>
                          </form>
                        </Disclosure>
                      )}

                    {tenancy.charges.length > 0 && (
                      <div id={`konto-${tenancy.id}`} className="scroll-mt-24">
                        {/* Nach dem Abhaken bleibt das Konto offen und die Seite
                            landet wieder hier - ueber ?konto= und den Anker. */}
                        <Disclosure summary={`Mietkonto (${tenancy.charges.length} Monate)`} defaultOpen={flash.konto === tenancy.id}>
                          <Table>
                            <thead>
                              <tr>
                                <Th>{t("Monat")}</Th>
                                <Th>{t("Fällig")}</Th>
                                <Th align="right">{t("Soll")}</Th>
                                <Th align="right">{t("Bezahlt")}</Th>
                                <Th align="right">{t("Status")}</Th>
                                <Th align="right">{t("Aktion")}</Th>
                              </tr>
                            </thead>
                            <tbody>
                              {tenancy.charges.map((charge) => {
                                const zugeordnet = charge.allocations.reduce((s, a) => s + a.amountCents, 0);
                                const paid = charge.status === "PAID" ? charge.amountCents : Math.min(charge.amountCents, zugeordnet);
                                const perKonto = charge.allocations.length > 0;
                                const istBezahlt = charge.status === "PAID";
                                const istErlassen = charge.status === "WAIVED";
                                const zurueck = `/mieter/${tenant.id}?konto=${tenancy.id}#konto-${tenancy.id}`;
                                return (
                                  <tr key={charge.id} className={istBezahlt ? "bg-emerald-50/50" : ""}>
                                    <Td>
                                      {monat(charge.periodYear, charge.periodMonth)}
                                      {charge.kind === "DEPOSIT" && (
                                        <span className="ml-2"><Badge tone="brand">{t("Kaution")}</Badge></span>
                                      )}
                                    </Td>
                                    <Td className="text-ink-600">{datum(charge.dueDate)}</Td>
                                    <Td align="right" className="tabular-nums">
                                      {geld(charge.amountCents)}
                                    </Td>
                                    <Td align="right" className="tabular-nums">
                                      {geld(paid)}
                                      {!istBezahlt && !istErlassen && paid > 0 && (
                                        <p className="text-xs text-amber-600">
                                          {t("noch {betrag} offen", { betrag: geld(charge.amountCents - paid) })}
                                        </p>
                                      )}
                                    </Td>
                                    <Td align="right">
                                      <ChargeBadge status={charge.status} />
                                    </Td>
                                    <Td align="right">
                                      {!istBezahlt && !istErlassen && (
                                        <form action={markChargePaid}>
                                          <input type="hidden" name="id" value={charge.id} />
                                          <input type="hidden" name="back" value={zurueck} />
                                          <button
                                            type="submit"
                                            className="btn btn-secondary btn-sm whitespace-nowrap"
                                            title={t("Eingang im Online-Banking gesehen – als bezahlt abhaken")}
                                          >
                                            {t("✓ Abhaken")}
                                          </button>
                                        </form>
                                      )}
                                      {istBezahlt && !perKonto && (
                                        <form action={reopenCharge}>
                                          <input type="hidden" name="id" value={charge.id} />
                                          <input type="hidden" name="back" value={zurueck} />
                                          <button type="submit" className="btn btn-ghost btn-sm" title={t("Haken zurücknehmen")}>
                                            {t("Rückgängig")}
                                          </button>
                                        </form>
                                      )}
                                    </Td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </Table>
                        </Disclosure>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Steht das Formular schon oben, waere es hier nur ein Doppel. */}
        {!formularOben && (
          <div className="mt-5 border-t border-ink-200 pt-4">
            <Disclosure summary={t("Weiteres Bett zuweisen")}>
              <BettZuweisen tenantId={tenant.id} beds={beds} t={t} prefix="unten" />
            </Disclosure>
          </div>
        )}
      </Card>

      {/* --- Dokumente -----------------------------------------------------
          Alles, was zur Person gehoert: Kuendigung, Ausweis, unterschriebener
          Vertrag. Hochladen direkt hier, auch per Handykamera. */}
      <div className="mt-6">
        <Card id="dokumente" className="scroll-mt-4" title={t("Dokumente")} description={t("Kündigungen, Ausweise, unterschriebene Verträge und andere Unterlagen zum Bewohner.")} padded={false}>
          {tenant.documents.length > 0 && (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Titel")}</Th>
                  <Th>{t("Datum")}</Th>
                  <Th align="right">{t("Aktion")}</Th>
                </tr>
              </thead>
              <tbody>
                {tenant.documents.map((document) => {
                  const link =
                    document.driveUrl ??
                    (document.localPath ? `/api/dateien/${document.localPath.split("/").map(encodeURIComponent).join("/")}` : null);
                  return (
                    <tr key={document.id}>
                      <Td>
                        <span className="font-medium text-ink-900">{document.title}</span>
                        {document.category && document.category !== document.title && (
                          <span className="ml-2">
                            <Badge tone={document.category === "Kündigung" ? "warning" : "neutral"}>{t(document.category)}</Badge>
                          </span>
                        )}
                        {document.kind === "CONTRACT" && !document.category && (
                          <span className="ml-2">
                            <Badge tone="brand">{t("Mietvertrag")}</Badge>
                          </span>
                        )}
                        {document.notes && <p className="text-xs text-ink-500">{document.notes}</p>}
                      </Td>
                      <Td className="whitespace-nowrap text-ink-600">{datum(document.documentDate ?? document.uploadedAt)}</Td>
                      <Td align="right">
                        <div className="flex items-center justify-end gap-1">
                          {link ? (
                            <a href={link} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                              {t("Öffnen")}
                            </a>
                          ) : (
                            <span className="text-ink-500">–</span>
                          )}
                          <form action={deleteMieterDokument}>
                            <input type="hidden" name="id" value={document.id} />
                            <ConfirmButton message={t("Dokument „{titel}“ wirklich löschen?", { titel: document.title })} className="btn btn-ghost btn-sm text-rose-700">
                              {t("Löschen")}
                            </ConfirmButton>
                          </form>
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}

          <form
            action={uploadMieterDokument}
            encType="multipart/form-data"
            className={`grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4 lg:items-end ${tenant.documents.length > 0 ? "border-t border-ink-200" : ""}`}
          >
            <input type="hidden" name="tenantId" value={tenant.id} />
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="datei">{t("Datei *")}</label>
              <BelegDatei name="datei" />
            </div>
            <div>
              <label htmlFor="dok-art">{t("Art")}</label>
              <select id="dok-art" name="art" defaultValue="Kündigung">
                {MIETER_DOKUMENT_ARTEN.map((art) => (
                  <option key={art} value={art}>
                    {t(art)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dok-titel">{t("Titel")}</label>
              <input id="dok-titel" name="titel" placeholder={t("z. B. Kündigung zum 15.11.2026")} />
            </div>
            <div>
              <label htmlFor="dok-datum">{t("Datum")}</label>
              <input id="dok-datum" name="datum" type="date" defaultValue={toDateInput(new Date())} />
            </div>
            <div>
              <button type="submit" className="btn btn-primary w-full">
                {t("Dokument ablegen")}
              </button>
            </div>
          </form>
        </Card>
      </div>

      {/* --- Stammdaten ---------------------------------------------------- */}
      <div className="mt-6">
        <Card id="stammdaten" className="scroll-mt-4" title={t("Stammdaten bearbeiten")}>
          <form action={updateTenant} className="space-y-4">
            <input type="hidden" name="id" value={tenant.id} />

            <div className="grid gap-4 sm:grid-cols-2">
              <p className="sm:col-span-2 border-b border-ink-200/70 pb-1.5 pt-2 text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-ink-500">
                {t("Person")}
              </p>
              <div>
                <label htmlFor="firstName">{t("Vorname")}</label>
                <input id="firstName" name="firstName" defaultValue={tenant.firstName} required />
              </div>
              <div>
                <label htmlFor="lastName">{t("Nachname")}</label>
                <input id="lastName" name="lastName" defaultValue={tenant.lastName} />
              </div>
              <div>
                <label htmlFor="email">{t("E-Mail")}</label>
                <input id="email" name="email" type="email" defaultValue={tenant.email} />
              </div>
              <div>
                <label htmlFor="privateEmail">{t("E-Mail privat")}</label>
                <input id="privateEmail" name="privateEmail" type="email" defaultValue={tenant.privateEmail ?? ""} />
              </div>
              <div>
                <label htmlFor="phone">{t("Telefon")}</label>
                <input id="phone" name="phone" type="tel" defaultValue={tenant.phone ?? ""} />
                <p className="field-hint">
                  {t("Mit Landesvorwahl, z. B. +49 151 2345678 – für den WhatsApp-Link bei den Mieteingängen.")}
                </p>
              </div>
              <div>
                <label htmlFor="birthDate">{t("Geburtsdatum")}</label>
                <input
                  id="birthDate"
                  name="birthDate"
                  type="date"
                  defaultValue={toDateInput(tenant.birthDate)}
                />
              </div>
              <div>
                <label htmlFor="gender">{t("Geschlecht")}</label>
                <select id="gender" name="gender" defaultValue={tenant.gender ?? ""}>
                  <option value="">{t("– keine Angabe –")}</option>
                  <option value="M">{t("männlich")}</option>
                  <option value="W">{t("weiblich")}</option>
                  <option value="D">{t("divers")}</option>
                </select>
                <p className="field-hint">{t("Für die Kästchen in der Wohnungsgeberbestätigung.")}</p>
              </div>
              <div>
                <label htmlFor="nationality">{t("Staatsangehörigkeit")}</label>
                <input id="nationality" name="nationality" defaultValue={tenant.nationality ?? ""} />
              </div>
              <p className="sm:col-span-2 border-b border-ink-200/70 pb-1.5 pt-2 text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-ink-500">
                {t("Ausweis und Meldeanschrift")}
              </p>
              <div>
                <label htmlFor="idType">{t("Ausweisart")}</label>
                <select id="idType" name="idType" defaultValue={tenant.idType ?? ""}>
                  <option value="">{t("– keine Angabe –")}</option>
                  <option value="Personalausweis">{t("Personalausweis")}</option>
                  <option value="Reisepass">{t("Reisepass")}</option>
                  <option value="Aufenthaltstitel">{t("Aufenthaltstitel")}</option>
                </select>
              </div>
              <div>
                <label htmlFor="idNumber">{t("Ausweisnummer")}</label>
                <input id="idNumber" name="idNumber" defaultValue={tenant.idNumber ?? ""} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="street">{t("Straße (Meldeanschrift)")}</label>
                <input id="street" name="street" defaultValue={tenant.street ?? ""} />
              </div>
              <div>
                <label htmlFor="zip">PLZ</label>
                <input id="zip" name="zip" defaultValue={tenant.zip ?? ""} />
              </div>
              <div>
                <label htmlFor="city">{t("Ort")}</label>
                <input id="city" name="city" defaultValue={tenant.city ?? ""} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="country">{t("Land")}</label>
                <input id="country" name="country" defaultValue={tenant.country ?? "Deutschland"} />
              </div>
              <p className="sm:col-span-2 border-b border-ink-200/70 pb-1.5 pt-2 text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-ink-500">
                {t("Auftraggeber / Entsendefirma")}
              </p>
              <div>
                <label htmlFor="company">{t("Firma")}</label>
                <input id="company" name="company" defaultValue={tenant.company ?? ""} />
              </div>
              <div>
                <label htmlFor="companyVatId">{t("USt-IdNr.")}</label>
                <input id="companyVatId" name="companyVatId" defaultValue={tenant.companyVatId ?? ""} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="companyStreet">{t("Firmenstraße")}</label>
                <input id="companyStreet" name="companyStreet" defaultValue={tenant.companyStreet ?? ""} />
              </div>
              <div>
                <label htmlFor="companyZip">{t("Firmen-PLZ")}</label>
                <input id="companyZip" name="companyZip" defaultValue={tenant.companyZip ?? ""} />
              </div>
              <div>
                <label htmlFor="companyCity">{t("Firmenort")}</label>
                <input id="companyCity" name="companyCity" defaultValue={tenant.companyCity ?? ""} />
              </div>
              <p className="sm:col-span-2 border-b border-ink-200/70 pb-1.5 pt-2 text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-ink-500">
                {t("Sonstiges")}
              </p>
              <div className="sm:col-span-2">
                <label htmlFor="notes">{t("Notizen")}</label>
                <textarea id="notes" name="notes" rows={3} defaultValue={tenant.notes ?? ""} />
              </div>
            </div>

            <button type="submit" className="btn btn-primary">
              {t("Stammdaten speichern")}
            </button>
          </form>
        </Card>
      </div>

      <div className="mt-6">
        <Card title={t("Mieter löschen")} description={t("Nur möglich, wenn kein laufendes Mietverhältnis besteht.")}>
          <form action={deleteTenant}>
            <input type="hidden" name="id" value={tenant.id} />
            <ConfirmButton
              message={t("{name} wirklich löschen? Verträge und Mietkonto werden mitgelöscht.", { name: `${tenant.firstName} ${tenant.lastName}` })}
            >
              {t("Mieter endgültig löschen")}
            </ConfirmButton>
          </form>
        </Card>
      </div>
    </>
  );
}

/**
 * Bett zuweisen - einmal ganz oben, wenn noch keins da ist, sonst unten
 * eingeklappt fuer ein weiteres. Dieselben Felder, damit sich nichts
 * auseinanderentwickelt.
 */
function BettZuweisen({
  tenantId,
  beds,
  t,
  prefix,
}: {
  tenantId: string;
  beds: Awaited<ReturnType<typeof bedOptions>>;
  t: Uebersetzen;
  /** Eindeutige Feld-IDs, falls das Formular zweimal auf der Seite steht. */
  prefix: string;
}) {
  const id = (name: string) => `${prefix}-${name}`;
  return (
    <form action={createTenancy} className="space-y-4">
      <input type="hidden" name="tenantId" value={tenantId} />
      <BedPicker beds={beds} required rentFieldId={id("newTenancyRent")} idPrefix={`${prefix}-`} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor={id("newStart")}>{t("Mietbeginn *")}</label>
          <input
            id={id("newStart")}
            name="startDate"
            type="date"
            required
            defaultValue={toDateInput(new Date())}
          />
        </div>
        <div>
          <label htmlFor={id("newEnd")}>{t("Mietende")}</label>
          <input id={id("newEnd")} name="endDate" type="date" />
        </div>
        <div>
          <label htmlFor={id("newBillingDay")}>{t("Fällig am")}</label>
          <input
            id={id("newBillingDay")}
            name="billingDay"
            type="number"
            min={1}
            max={28}
            defaultValue={1}
          />
        </div>
        <div>
          <label htmlFor={id("newTenancyRent")}>{t("Miete / Monat")}</label>
          <input id={id("newTenancyRent")} name="monthlyRentCents" inputMode="decimal" />
        </div>
        <div>
          <label htmlFor={id("newUtilities")}>{t("davon Nebenkosten")}</label>
          <input id={id("newUtilities")} name="utilitiesCents" inputMode="decimal" defaultValue="0,00" />
        </div>
        <div>
          <label htmlFor={id("newDeposit")}>{t("Kaution")}</label>
          <input id={id("newDeposit")} name="depositCents" inputMode="decimal" defaultValue={centsToInput(STANDARD_KAUTION_CENTS)} />
          <p className="field-hint">{t("0,00 eintragen = keine Kaution")}</p>
        </div>
      </div>
      <button type="submit" className="btn btn-primary">
        {t("Bett zuweisen und Vertrag erzeugen")}
      </button>
    </form>
  );
}
