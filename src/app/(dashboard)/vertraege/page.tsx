import Link from "next/link";

import { VertragHochladen } from "@/components/vertrag-hochladen";
import { VertraegeZip } from "@/components/vertraege-zip";
import { vertragsExportStand } from "@/lib/vertrags-export";
import { createContractForTenancy, endContract } from "@/app/actions/contracts";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  Flash,
  PageHeader,
  StatCard,
  Table,
  Td,
  Th,
} from "@/components/ui";
import { ConfirmButton } from "@/components/interactive";
import { ContractBadge } from "@/components/status";
import { ListenFilter } from "@/components/listenfilter";
import { prisma } from "@/lib/db";

import { requireAdmin } from "@/lib/auth";
import { oberflaeche, uebersetzer } from "@/lib/i18n";

/** Der Reiter im Browser gehoert zur Oberflaeche und folgt der Sprache. */
export async function generateMetadata() {
  const t = await uebersetzer();
  return { title: t("Mietverträge") };
}
export const dynamic = "force-dynamic";

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; fehler?: string; status?: string }>;
}) {
  const { t, datum, geld } = await oberflaeche();
  await requireAdmin();
  const params = await searchParams;
  const status = params.status ?? "";
  const heute = new Date();

  const [contracts, counts, ohneVertrag, ehemalige, inAblage, laufendeMietverhaeltnisse, laufendUnterschrieben] =
    await Promise.all([
    prisma.contract.findMany({
      where: status ? { status } : {},
      include: {
        tenancy: {
          include: {
            tenant: true,
            bed: { include: { room: { include: { property: true } } } },
          },
        },
        documents: { select: { id: true, driveUrl: true }, orderBy: { uploadedAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    prisma.contract.groupBy({ by: ["status"], _count: { _all: true } }),
    // Mietverhältnisse aktiver Mieter, zu denen kein Vertrag existiert.
    prisma.tenancy.findMany({
      where: { contract: null, tenant: { status: { not: "EHEMALIG" } } },
      include: {
        tenant: true,
        bed: { include: { room: { include: { property: true } } } },
      },
      orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: "desc" }],
      take: 300,
    }),
    // Ehemalige Mieter ohne eigenen Vertragsdatensatz: ausgezogen, oft ohne
    // bekanntes Bett. Wer einen Vertrag hat, steht schon in der Tabelle oben.
    prisma.tenant.findMany({
      where: { status: "EHEMALIG", tenancies: { none: { contract: { isNot: null } } } },
      include: {
        documents: {
          where: { kind: "CONTRACT" },
          select: { id: true, title: true, driveUrl: true, documentDate: true },
          orderBy: { documentDate: "asc" },
        },
        tenancies: {
          include: { bed: { include: { room: { include: { property: true } } } } },
          orderBy: { startDate: "asc" },
        },
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: 300,
    }),
    prisma.document.count({ where: { kind: "CONTRACT", tenantId: null } }),
    // Abgleich: wie viele Mietverhältnisse laufen gerade überhaupt?
    prisma.tenancy.count({
      where: {
        tenant: { status: { not: "EHEMALIG" } },
        status: { not: "ENDED" },
        OR: [{ endDate: null }, { endDate: { gte: heute } }],
      },
    }),
    // Als hinterlegt zaehlt nur, was der Mieter unterschrieben hat - ein
    // versendeter oder angesehener Vertrag ist noch kein Vertrag.
    prisma.tenancy.count({
      where: {
        tenant: { status: { not: "EHEMALIG" } },
        status: { not: "ENDED" },
        OR: [{ endDate: null }, { endDate: { gte: heute } }],
        contract: { status: "SIGNED" },
      },
    }),
  ]);

  const istAktiv = (tenancy: (typeof ohneVertrag)[number]) =>
    tenancy.status !== "ENDED" && (!tenancy.endDate || tenancy.endDate >= heute);
  const aktiveOhneVertrag = ohneVertrag.filter(istAktiv).length;

  const countFor = (value: string) =>
    counts.find((entry) => entry.status === value)?._count._all ?? 0;

  // Der eigentliche Abgleich: zu jedem laufenden Mietverhältnis gehört ein
  // Vertrag. Was hier fehlt, steht unten namentlich in der Liste.
  const mitVertrag = laufendUnterschrieben;
  const ohneUnterschrift = Math.max(0, laufendeMietverhaeltnisse - laufendUnterschrieben);

  /** Der hinterlegte Scan bzw. das erzeugte PDF eines Vertrags. */
  const vertragsPdf = (contract: (typeof contracts)[number]) =>
    contract.pdfUrl ?? contract.documents.find((d) => d.driveUrl)?.driveUrl ?? null;

  // Alle laufenden, unterschriebenen Vertraege als eine ZIP - wie in der Bank-Ansicht.
  const aktiveVertraege = (await vertragsExportStand(new Date())).aktiv
    .filter((z) => z.contractId && z.pdf)
    .sort((a, b) => a.mieter.localeCompare(b.mieter, "de"));
  const zipDateien = aktiveVertraege.map((v) => ({
    url: `/api/bank/vertrag/${v.contractId}`,
    zipPfad: `Mietvertraege/${v.mieter.replace(/[\\/:*?"<>|]+/g, "-")}${aktiveVertraege.filter((x) => x.mieter === v.mieter).length > 1 ? ` (${v.contractId!.slice(-4)})` : ""}.pdf`,
  }));
  const heuteIso = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader
        title={t("Mietverträge")}
        description={t("Vom Entwurf über den Versand bis zur Unterschrift.")}
        actions={
          <>
            <VertraegeZip
              klein
              dateien={zipDateien}
              dateiname={`Wohnwerk-aktive-Mietvertraege-${heuteIso}.zip`}
              beschriftung={t("Aktive Verträge als ZIP ({anzahl})", { anzahl: zipDateien.length })}
            />
            <Link href="/bank" className="btn btn-secondary">
              {t("Bank-Ansicht")}
            </Link>
            <Link href="/vertraege/export" className="btn btn-secondary">
              {t("Export")}
            </Link>
            <Link href="/vertraege/ablage" className="btn btn-secondary">
              {t("Ablage")}{inAblage > 0 ? ` (${inAblage})` : ""}
            </Link>
            <Link href="/mieter/neu" className="btn btn-primary">
              {t("Neuer Mieter mit Vertrag")}
            </Link>
          </>
        }
      />

      <Flash ok={params.ok} fehler={params.fehler} />

      {/* Abgleich laufende Mietverhältnisse gegen vorhandene Verträge */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label={t("Laufende Mietverhältnisse")} value={String(laufendeMietverhaeltnisse)} />
        <StatCard
          label={t("Unterschrieben hinterlegt")}
          value={t("{mit} von {gesamt}", { mit: mitVertrag, gesamt: laufendeMietverhaeltnisse })}
          tone={ohneUnterschrift === 0 ? "success" : "neutral"}
          hint={t("nur vom Mieter unterschriebene Verträge")}
        />
        <StatCard
          label={t("Unterschrift fehlt")}
          value={String(ohneUnterschrift)}
          tone={ohneUnterschrift > 0 ? "danger" : "success"}
          href={ohneUnterschrift > aktiveOhneVertrag ? "/vertraege?status=SENT" : undefined}
          hint={
            ohneUnterschrift > 0
              ? t("{ohne} ohne Vertrag, {offen} versendet, aber nicht unterschrieben", {
                  ohne: aktiveOhneVertrag,
                  offen: ohneUnterschrift - aktiveOhneVertrag,
                })
              : t("alle vollständig")
          }
        />
        <StatCard
          label={t("In der Ablage")}
          value={String(inAblage)}
          tone={inAblage > 0 ? "warning" : "success"}
          href="/vertraege/ablage"
          hint={inAblage > 0 ? t("noch keinem Mieter zugeordnet") : t("alles zugeordnet")}
        />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label={t("Entwürfe")} value={String(countFor("DRAFT"))} href="/vertraege?status=DRAFT" />
        <StatCard
          label={t("Versendet")}
          value={String(countFor("SENT") + countFor("VIEWED"))}
          tone="info"
          href="/vertraege?status=SENT"
        />
        <StatCard
          label={t("Unterschrieben")}
          value={String(countFor("SIGNED"))}
          tone="success"
          href="/vertraege?status=SIGNED"
        />
        <StatCard
          label={t("Beendet")}
          value={String(countFor("ENDED") + countFor("CANCELLED"))}
          href="/vertraege?status=ENDED"
        />
      </div>

      {inAblage > 0 && (
        <div className="mt-6">
          <Alert tone="warning" title={t("{anzahl} Vertrag/Verträge warten auf Zuordnung", { anzahl: inAblage })}>
            {t("In der Ablage liegen eingescannte Mietverträge, die keinem Mieter zugeordnet werden konnten – oft weil der Name anders geschrieben ist.")}{" "}
            <Link href="/vertraege/ablage" className="font-semibold underline">
              {t("Jetzt zuordnen")}
            </Link>
          </Alert>
        </div>
      )}

      <ListenFilter placeholder={t("Name, Vertragsnummer, Objekt …")} zeilen="tbody tr" gruppen=".card" className="mt-6">
      {ohneVertrag.length > 0 && (
        <div className="mt-6">
          <Card
            title={t("Mieter ohne Mietvertrag")}
            description={t("{aktiv} aktive und {frueher} frühere Mietverhältnisse ohne hinterlegten Vertrag. Liegt der Vertrag als Scan vor, ordnen Sie ihn in der Ablage zu.", { aktiv: aktiveOhneVertrag, frueher: ohneVertrag.length - aktiveOhneVertrag })}
            padded={false}
          >
            <Table>
              <thead>
                <tr>
                  <Th>{t("Mieter")}</Th>
                  <Th>{t("Unterkunft")}</Th>
                  <Th>{t("Zeitraum")}</Th>
                  <Th align="right">{t("Miete")}</Th>
                  <Th align="right">{t("Status")}</Th>
                  <Th align="right">{t("Aktion")}</Th>
                </tr>
              </thead>
              <tbody>
                {ohneVertrag.map((tenancy) => {
                  const aktiv = istAktiv(tenancy);
                  return (
                    <tr key={tenancy.id} className="hover:bg-brand-100">
                      <Td>
                        <Link
                          href={`/mieter/${tenancy.tenantId}`}
                          className="font-medium hover:text-brand-700"
                        >
                          {tenancy.tenant.firstName} {tenancy.tenant.lastName}
                        </Link>
                        <p className="font-mono text-xs text-ink-500">{tenancy.reference}</p>
                      </Td>
                      <Td className="text-ink-600">
                        {tenancy.bed.room.property.name}
                        <p className="text-xs text-ink-500">
                          {tenancy.bed.room.name} · {tenancy.bed.label}
                        </p>
                      </Td>
                      <Td className="whitespace-nowrap text-ink-600">
                        {datum(tenancy.startDate)} –{" "}
                        {tenancy.endDate ? datum(tenancy.endDate) : "offen"}
                      </Td>
                      <Td align="right" className="tabular-nums">
                        {geld(tenancy.monthlyRentCents)}
                      </Td>
                      <Td align="right">
                        <span className="inline-flex flex-wrap justify-end gap-1.5">
                          <Badge tone={aktiv ? "success" : "neutral"}>
                            {aktiv ? "Aktiv" : "Ausgezogen"}
                          </Badge>
                          <Badge tone="danger">{t("Mietvertrag fehlt")}</Badge>
                        </span>
                      </Td>
                      <Td align="right">
                        <div className="mb-1.5">
                          <VertragHochladen tenancyId={tenancy.id} zurueck="/vertraege" kompakt />
                        </div>
                        <form action={createContractForTenancy}>
                          <input type="hidden" name="tenancyId" value={tenancy.id} />
                          <input type="hidden" name="back" value="/vertraege" />
                          <button
                            type="submit"
                            className="btn btn-secondary btn-sm"
                            title={t("Vertragsentwurf für dieses Mietverhältnis anlegen")}
                          >
                            {t("Vertrag anlegen")}
                          </button>
                        </form>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
        </div>
      )}

      <div className="mt-6">
        <Card padded={false}>
          <form className="flex flex-wrap items-end gap-3 border-b border-ink-200 p-4">
            <div className="w-56">
              <label htmlFor="status">{t("Status")}</label>
              <select id="status" name="status" defaultValue={status}>
                <option value="">{t("Alle")}</option>
                <option value="DRAFT">{t("Entwurf")}</option>
                <option value="SENT">{t("Versendet")}</option>
                <option value="VIEWED">{t("Geöffnet")}</option>
                <option value="SIGNED">{t("Unterschrieben")}</option>
                <option value="ENDED">{t("Beendet")}</option>
                <option value="CANCELLED">{t("Storniert")}</option>
              </select>
            </div>
            <button type="submit" className="btn btn-secondary">
              {t("Filtern")}
            </button>
            {status && (
              <Link href="/vertraege" className="btn btn-ghost">
                {t("Zurücksetzen")}
              </Link>
            )}
          </form>

          {contracts.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={t("Keine Verträge")}
                description={t("Sobald Sie einem Mieter ein Bett zuweisen, entsteht automatisch ein Vertragsentwurf.")}
                action={
                  <Link href="/mieter/neu" className="btn btn-primary">
                    {t("Mieter anlegen")}
                  </Link>
                }
              />
            </div>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("Vertrag")}</Th>
                  <Th>{t("Mieter")}</Th>
                  <Th>{t("Unterkunft")}</Th>
                  <Th>{t("Mietbeginn")}</Th>
                  <Th align="right">{t("Miete")}</Th>
                  <Th>{t("Dokument")}</Th>
                  <Th align="right">{t("Status")}</Th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((contract) => (
                  <tr key={contract.id} className="hover:bg-brand-100">
                    <Td>
                      <Link
                        href={`/vertraege/${contract.id}`}
                        className="font-mono text-xs font-semibold text-ink-900 hover:text-brand-700"
                      >
                        {contract.contractNumber}
                      </Link>
                    </Td>
                    <Td>
                      <Link
                        href={`/mieter/${contract.tenancy.tenantId}`}
                        className="font-medium hover:text-brand-700"
                      >
                        {contract.tenancy.tenant.firstName} {contract.tenancy.tenant.lastName}
                      </Link>
                      <p className="text-xs text-ink-500">{contract.tenancy.tenant.email}</p>
                    </Td>
                    <Td className="text-ink-600">
                      {contract.tenancy.bed.room.property.name}
                      <p className="text-xs text-ink-500">
                        {contract.tenancy.bed.room.name} · {contract.tenancy.bed.label}
                      </p>
                    </Td>
                    <Td className="text-ink-600">{datum(contract.tenancy.startDate)}</Td>
                    <Td align="right" className="tabular-nums">
                      {geld(contract.tenancy.monthlyRentCents)}
                    </Td>
                    <Td>
                      {vertragsPdf(contract) ? (
                        <a
                          href={vertragsPdf(contract)!}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-ghost btn-sm"
                        >
                          {t("Vertrag öffnen")}
                        </a>
                      ) : (
                        <Badge tone="warning">{t("Kein Dokument")}</Badge>
                      )}
                      {!["SIGNED", "ENDED", "CANCELLED"].includes(contract.status) && (
                        <div className="mt-1.5">
                          <VertragHochladen tenancyId={contract.tenancyId} zurueck={`/vertraege${status ? `?status=${status}` : ""}`} kompakt />
                        </div>
                      )}
                      <p className="mt-1 text-xs text-ink-500">
                        {contract.signedAt
                          ? t("unterschrieben {datum}", { datum: datum(contract.signedAt) })
                          : contract.viewedAt
                            ? t("geöffnet {datum}", { datum: datum(contract.viewedAt) })
                            : contract.sentAt
                              ? `versendet ${datum(contract.sentAt)}`
                              : `angelegt ${datum(contract.createdAt)}`}
                      </p>
                    </Td>
                    <Td align="right">
                      <ContractBadge status={contract.status} />
                      {contract.status !== "ENDED" && contract.status !== "CANCELLED" && (
                        <form action={endContract} className="mt-1.5">
                          <input type="hidden" name="id" value={contract.id} />
                          <input type="hidden" name="back" value="/vertraege" />
                          <ConfirmButton
                            className="btn btn-ghost btn-sm"
                            message={`Vertrag von ${contract.tenancy.tenant.firstName} ${contract.tenancy.tenant.lastName} beenden? Das Mietverhältnis wird beendet und der Mieter gilt als ehemalig.`}
                          >
                            {t("Vertrag beenden")}
                          </ConfirmButton>
                        </form>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      {ehemalige.length > 0 && (
        <div className="mt-6">
          <Card
            title={t("Ehemalige Mieter – Verträge beendet")}
            description={`${ehemalige.length} Personen sind ausgezogen; zu ihnen ist kein Bett mehr hinterlegt. Die Verträge bleiben für die Buchhaltung erhalten.`}
            padded={false}
          >
            <Table>
              <thead>
                <tr>
                  <Th>{t("Mieter")}</Th>
                  <Th>{t("Unterkunft")}</Th>
                  <Th>{t("Vertragsdatum")}</Th>
                  <Th>{t("Dokument")}</Th>
                  <Th align="right">{t("Status")}</Th>
                </tr>
              </thead>
              <tbody>
                {ehemalige.map((mieter) => {
                  const objekt = mieter.tenancies[0]?.bed.room.property.name ?? null;
                  const zeitraum = mieter.tenancies[0];
                  return (
                    <tr key={mieter.id} className="hover:bg-brand-100">
                      <Td>
                        <Link
                          href={`/mieter/${mieter.id}`}
                          className="font-medium hover:text-brand-700"
                        >
                          {mieter.firstName} {mieter.lastName}
                        </Link>
                      </Td>
                      <Td className="text-ink-600">
                        {objekt ?? <span className="text-xs text-ink-500">{t("nicht hinterlegt")}</span>}
                        {zeitraum && (
                          <p className="text-xs text-ink-500">
                            {datum(zeitraum.startDate)} –{" "}
                            {zeitraum.endDate ? datum(zeitraum.endDate) : "offen"}
                          </p>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap text-ink-600">
                        {mieter.documents[0]?.documentDate
                          ? datum(mieter.documents[0].documentDate)
                          : "–"}
                      </Td>
                      <Td>
                        {mieter.documents.length === 0 ? (
                          <Badge tone="warning">{t("Kein Dokument")}</Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {mieter.documents.map((dokument, index) => (
                              <a
                                key={dokument.id}
                                href={dokument.driveUrl ?? "#"}
                                target="_blank"
                                rel="noreferrer"
                                className="btn btn-ghost btn-sm"
                              >
                                {mieter.documents.length > 1
                                  ? t("Vertrag {nummer}", { nummer: index + 1 })
                                  : t("Vertrag öffnen")}
                              </a>
                            ))}
                          </div>
                        )}
                      </Td>
                      <Td align="right">
                        <Badge tone="neutral">{t("Beendet")}</Badge>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </Card>
        </div>
      )}
      </ListenFilter>
    </>
  );
}
