import Link from "next/link";

import { gehen, kommen, zeitLoeschen, zeitSpeichern } from "@/app/actions/zeiterfassung";
import { ConfirmButton } from "@/components/interactive";
import { LaufendeZeit } from "@/components/laufende-zeit";
import { LogoHell } from "@/components/logo";
import { Alert, Badge, Table, Td, Th } from "@/components/ui";
import { isAdmin, requireZeitUser, ROLES } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  datumZuBerlin,
  dezimalStunden,
  monatsGrenzen,
  monatVerschieben,
  monatVon,
  nettoMinuten,
  stundenText,
} from "@/lib/zeiterfassung";

export async function generateMetadata() {
  return { title: "Zeiterfassung · Wohnwerk" };
}
export const dynamic = "force-dynamic";

const WOCHENTAG = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

function tagText(tag: string): string {
  const [j, m, t] = tag.split("-").map(Number);
  const wt = WOCHENTAG[new Date(Date.UTC(j, m - 1, t)).getUTCDay()];
  return `${wt}, ${String(t).padStart(2, "0")}.${String(m).padStart(2, "0")}.`;
}

function monatText(monat: string): string {
  const [j, m] = monat.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(j, m - 1, 1)));
}

/**
 * Zeiterfassung: Mitarbeiter stempeln hier und sehen ihre Zeiten. Die
 * Verwaltung sieht alle Mitarbeiter, traegt nach, aendert und loescht -
 * mit Aenderungsspur am Eintrag.
 */
export default async function ZeitPage({
  searchParams,
}: {
  searchParams: Promise<{ monat?: string; wer?: string; ok?: string; fehler?: string }>;
}) {
  const user = await requireZeitUser();
  const admin = isAdmin(user);
  const p = await searchParams;

  const monat = p.monat && monatsGrenzen(p.monat) ? p.monat : monatVon(new Date());
  const grenzen = monatsGrenzen(monat)!;

  const mitarbeiterListe = admin
    ? await prisma.user.findMany({
        where: { active: true, role: { in: [ROLES.MITARBEITER, ROLES.ADMIN] } },
        select: { id: true, name: true, role: true },
        orderBy: [{ role: "desc" }, { name: "asc" }],
      })
    : [];
  // Mitarbeiter sehen nur sich selbst; die Verwaltung waehlt.
  const werId = admin && p.wer && mitarbeiterListe.some((m) => m.id === p.wer) ? p.wer : admin && mitarbeiterListe.find((m) => m.role === ROLES.MITARBEITER)?.id || user.id;
  const wer = admin ? mitarbeiterListe.find((m) => m.id === werId) ?? { id: user.id, name: user.name } : { id: user.id, name: user.name };

  const [offen, eintraege] = await Promise.all([
    prisma.zeiteintrag.findFirst({ where: { userId: user.id, ende: null }, orderBy: { beginn: "desc" } }),
    prisma.zeiteintrag.findMany({
      where: { userId: wer.id, beginn: { gte: grenzen.von, lt: grenzen.bis } },
      orderBy: { beginn: "asc" },
    }),
  ]);

  const summe = eintraege.reduce((s, e) => s + nettoMinuten(e.beginn, e.ende, e.pauseMinuten), 0);
  const tage = new Set(eintraege.map((e) => datumZuBerlin(e.beginn).tag)).size;
  const hier = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ monat, ...(admin ? { wer: wer.id } : {}), ...extra });
    return `/zeit?${q.toString()}`;
  };
  const zurueck = hier({});
  const heute = datumZuBerlin(new Date()).tag;

  return (
    <div className="min-h-[100dvh] bg-ink-100 pb-16">
      <header className="border-b-4 border-brand-600 bg-white">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <LogoHell className="h-9 w-auto" />
          <div className="flex items-center gap-2">
            <span className="text-sm text-ink-600">{user.name}</span>
            {admin && (
              <Link href="/" className="btn btn-secondary btn-sm">
                Zur Verwaltung
              </Link>
            )}
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="btn btn-secondary btn-sm">Abmelden</button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl space-y-5 px-4">
        <h1 className="mt-6 text-2xl font-bold text-brand-800">Zeiterfassung</h1>
        {p.ok && <Alert tone="success">{p.ok}</Alert>}
        {p.fehler && <Alert tone="danger">{p.fehler}</Alert>}

        {/* --- Stempeluhr (immer fuer den Angemeldeten selbst) --- */}
        <section className="card p-5">
          <h2 className="text-base font-bold text-brand-700">Stempeluhr</h2>
          {offen ? (
            <form action={gehen} className="mt-3 space-y-3">
              <input type="hidden" name="zurueck" value={zurueck} />
              <p className="text-sm text-ink-700">
                Eingestempelt seit <strong>{datumZuBerlin(offen.beginn).uhrzeit} Uhr</strong> · läuft{" "}
                <strong className="text-lg text-brand-700"><LaufendeZeit seit={offen.beginn.toISOString()} /></strong> Std.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="pause">Pause (Minuten)</label>
                  <input id="pause" name="pause" type="number" min={0} max={600} inputMode="numeric" placeholder="automatisch" />
                  <p className="field-hint">Leer: gesetzliche Pause (über 6 Std. 30 Min., über 9 Std. 45 Min.)</p>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="notiz-gehen">Notiz (optional)</label>
                  <input id="notiz-gehen" name="notiz" maxLength={500} placeholder="z. B. Objekt, Tätigkeit" />
                </div>
              </div>
              <button type="submit" className="btn btn-primary w-full py-3 text-base sm:w-auto">Gehen – ausstempeln</button>
            </form>
          ) : (
            <form action={kommen} className="mt-3 space-y-3">
              <input type="hidden" name="zurueck" value={zurueck} />
              <div>
                <label htmlFor="notiz-kommen">Notiz (optional)</label>
                <input id="notiz-kommen" name="notiz" maxLength={500} placeholder="z. B. Objekt, Tätigkeit" />
              </div>
              <button type="submit" className="btn btn-primary w-full py-3 text-base sm:w-auto">Kommen – einstempeln</button>
            </form>
          )}
        </section>

        {/* --- Auswahl Mitarbeiter und Monat --- */}
        <section className="card p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-brand-700">
                {admin ? `Zeiten von ${wer.name}` : "Meine Zeiten"} · {monatText(monat)}
              </h2>
              <p className="mt-1 text-sm text-ink-600">
                {tage} Arbeitstag(e) · <strong>{stundenText(summe)} Std.</strong> ({dezimalStunden(summe)} h)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={hier({ monat: monatVerschieben(monat, -1) })} className="btn btn-secondary btn-sm">← Vormonat</Link>
              <Link href={hier({ monat: monatVerschieben(monat, 1) })} className="btn btn-secondary btn-sm">Folgemonat →</Link>
              <a href={`/api/zeit/export?monat=${monat}&wer=${wer.id}`} className="btn btn-secondary btn-sm">Export (CSV)</a>
            </div>
          </div>
          {admin && mitarbeiterListe.length > 1 && (
            <form method="get" className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="monat" value={monat} />
              <div>
                <label htmlFor="wer">Mitarbeiter</label>
                <select id="wer" name="wer" defaultValue={wer.id}>
                  {mitarbeiterListe.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.role === ROLES.ADMIN ? " (Verwaltung)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-secondary">Anzeigen</button>
            </form>
          )}

          <div className="mt-4 overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Tag</Th>
                  <Th>Kommen</Th>
                  <Th>Gehen</Th>
                  <Th align="right">Pause</Th>
                  <Th align="right">Arbeitszeit</Th>
                  <Th>Notiz</Th>
                </tr>
              </thead>
              <tbody>
                {eintraege.length === 0 && (
                  <tr>
                    <Td className="text-ink-500">Keine Einträge in diesem Monat.</Td>
                  </tr>
                )}
                {eintraege.map((e) => {
                  const b = datumZuBerlin(e.beginn);
                  const en = e.ende ? datumZuBerlin(e.ende) : null;
                  return (
                    <tr key={e.id} className="align-top">
                      <Td className="whitespace-nowrap font-medium">{tagText(b.tag)}</Td>
                      <Td className="tabular-nums">{b.uhrzeit}</Td>
                      <Td className="tabular-nums">
                        {en ? `${en.uhrzeit}${en.tag !== b.tag ? " (+1)" : ""}` : <Badge tone="info">läuft</Badge>}
                      </Td>
                      <Td align="right" className="tabular-nums">{e.pauseMinuten} Min.</Td>
                      <Td align="right" className="tabular-nums font-semibold">{e.ende ? stundenText(nettoMinuten(e.beginn, e.ende, e.pauseMinuten)) : "–"}</Td>
                      <Td className="min-w-[12rem] text-sm text-ink-600">
                        {e.notiz}
                        {e.quelle === "nachgetragen" && (
                          <span className="ml-1"><Badge tone="neutral">nachgetragen</Badge></span>
                        )}
                        {e.geaendertAm && (
                          <p className="mt-1 text-xs text-ink-500">
                            geändert von {e.geaendertVon} · vorher: {e.vorher}
                          </p>
                        )}
                        {admin && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-xs font-semibold text-brand-700">Ändern / Löschen</summary>
                            <form action={zeitSpeichern} className="mt-2 grid gap-2 sm:grid-cols-2">
                              <input type="hidden" name="id" value={e.id} />
                              <input type="hidden" name="zurueck" value={zurueck} />
                              <div><label>Datum</label><input name="tag" type="date" defaultValue={b.tag} required /></div>
                              <div><label>Pause (Min.)</label><input name="pause" type="number" min={0} max={600} defaultValue={e.pauseMinuten} /></div>
                              <div><label>Kommen</label><input name="von" type="time" defaultValue={b.uhrzeit} required /></div>
                              <div><label>Gehen</label><input name="bis" type="time" defaultValue={en?.uhrzeit ?? ""} /></div>
                              <div className="sm:col-span-2"><label>Notiz</label><input name="notiz" defaultValue={e.notiz ?? ""} maxLength={500} /></div>
                              <button type="submit" className="btn btn-primary btn-sm">Speichern</button>
                            </form>
                            <form action={zeitLoeschen} className="mt-2">
                              <input type="hidden" name="id" value={e.id} />
                              <input type="hidden" name="zurueck" value={zurueck} />
                              <ConfirmButton className="btn btn-ghost btn-sm text-rose-700" message="Diesen Eintrag wirklich löschen?">
                                Eintrag löschen
                              </ConfirmButton>
                            </form>
                          </details>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        </section>

        {/* --- Nachtragen (Verwaltung) --- */}
        {admin && (
          <section className="card p-5">
            <h2 className="text-base font-bold text-brand-700">Zeit nachtragen</h2>
            <p className="mt-1 text-sm text-ink-600">
              Für vergessenes Stempeln oder Arbeit ohne Handy. Der Eintrag wird als „nachgetragen“ markiert.
            </p>
            <form action={zeitSpeichern} className="mt-3 grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="zurueck" value={zurueck} />
              <div className="sm:col-span-3">
                <label htmlFor="n-wer">Mitarbeiter</label>
                <select id="n-wer" name="userId" defaultValue={wer.id}>
                  {mitarbeiterListe.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
              <div><label htmlFor="n-tag">Datum</label><input id="n-tag" name="tag" type="date" defaultValue={heute} required /></div>
              <div><label htmlFor="n-von">Kommen</label><input id="n-von" name="von" type="time" required /></div>
              <div><label htmlFor="n-bis">Gehen</label><input id="n-bis" name="bis" type="time" required /></div>
              <div>
                <label htmlFor="n-pause">Pause (Minuten)</label>
                <input id="n-pause" name="pause" type="number" min={0} max={600} placeholder="automatisch" />
              </div>
              <div className="sm:col-span-2"><label htmlFor="n-notiz">Notiz</label><input id="n-notiz" name="notiz" maxLength={500} /></div>
              <div className="sm:col-span-3">
                <button type="submit" className="btn btn-primary">Nachtragen</button>
              </div>
            </form>
          </section>
        )}

        <p className="text-center text-xs text-ink-500">
          Zeiten werden in deutscher Ortszeit erfasst. Änderungen durch die Verwaltung bleiben mit altem Stand sichtbar.
        </p>
      </main>
    </div>
  );
}
