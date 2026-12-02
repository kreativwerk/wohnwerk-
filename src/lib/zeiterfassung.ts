/**
 * Zeiterfassung: Rechnen und Umrechnen - reine Funktionen ohne Datenbank.
 *
 * Gespeichert wird in UTC; eingegeben und angezeigt wird in deutscher
 * Ortszeit (Europe/Berlin), auch ueber die Sommerzeit-Umstellung hinweg.
 */

export const ZEITZONE = "Europe/Berlin";

/** Versatz von Berlin gegenueber UTC zu einem Zeitpunkt, in Minuten (+60 / +120). */
function versatzMinuten(zeitpunkt: Date): number {
  const teile = new Intl.DateTimeFormat("en-US", {
    timeZone: ZEITZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(zeitpunkt);
  const wert = (typ: string) => Number(teile.find((t) => t.type === typ)?.value ?? 0);
  const alsUtc = Date.UTC(wert("year"), wert("month") - 1, wert("day"), wert("hour"), wert("minute"));
  return Math.round((alsUtc - Math.floor(zeitpunkt.getTime() / 60000) * 60000) / 60000);
}

/** "2026-12-02" + "07:30" (Berliner Zeit) -> Zeitpunkt. Ungueltiges -> null. */
export function berlinZuDatum(tag: string, uhrzeit: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tag.trim());
  const u = /^(\d{1,2}):(\d{2})$/.exec(uhrzeit.trim());
  if (!d || !u) return null;
  const [j, m, t, h, min] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(u[1]), Number(u[2])];
  if (m < 1 || m > 12 || t < 1 || t > 31 || h > 23 || min > 59) return null;
  const naiv = Date.UTC(j, m - 1, t, h, min);
  // Zweimal rechnen: der Versatz kann sich genau an der Umstellung aendern.
  let ergebnis = naiv - versatzMinuten(new Date(naiv)) * 60000;
  ergebnis = naiv - versatzMinuten(new Date(ergebnis)) * 60000;
  return new Date(ergebnis);
}

/** Zeitpunkt -> { tag: "2026-12-02", uhrzeit: "07:30" } in Berliner Zeit. */
export function datumZuBerlin(zeitpunkt: Date): { tag: string; uhrzeit: string } {
  const teile = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZEITZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(zeitpunkt);
  const w = (typ: string) => teile.find((t) => t.type === typ)?.value ?? "00";
  return { tag: `${w("year")}-${w("month")}-${w("day")}`, uhrzeit: `${w("hour")}:${w("minute")}` };
}

/** Monat "2026-12" -> erster Moment des Monats und des Folgemonats (Berliner Zeit). */
export function monatsGrenzen(monat: string): { von: Date; bis: Date } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(monat);
  if (!m) return null;
  const jahr = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  const folge = mon === 12 ? `${jahr + 1}-01` : `${jahr}-${String(mon + 1).padStart(2, "0")}`;
  const von = berlinZuDatum(`${monat}-01`, "00:00");
  const bis = berlinZuDatum(`${folge}-01`, "00:00");
  return von && bis ? { von, bis } : null;
}

export function monatVon(zeitpunkt: Date): string {
  return datumZuBerlin(zeitpunkt).tag.slice(0, 7);
}

export function monatVerschieben(monat: string, um: number): string {
  const [j, m] = monat.split("-").map(Number);
  const gesamt = j * 12 + (m - 1) + um;
  return `${Math.floor(gesamt / 12)}-${String((gesamt % 12) + 1).padStart(2, "0")}`;
}

/**
 * Gesetzliche Mindestpause nach § 4 ArbZG: ueber 6 Stunden 30 Minuten,
 * ueber 9 Stunden 45 Minuten.
 */
export function gesetzlichePause(bruttoMinuten: number): number {
  if (bruttoMinuten > 9 * 60) return 45;
  if (bruttoMinuten > 6 * 60) return 30;
  return 0;
}

export function bruttoMinuten(beginn: Date, ende: Date): number {
  return Math.max(0, Math.round((ende.getTime() - beginn.getTime()) / 60000));
}

/** Arbeitszeit ohne Pause, nie negativ. */
export function nettoMinuten(beginn: Date, ende: Date | null, pauseMinuten: number): number {
  if (!ende) return 0;
  return Math.max(0, bruttoMinuten(beginn, ende) - Math.max(0, pauseMinuten));
}

/** 450 -> "7:30" */
export function stundenText(minuten: number): string {
  const vorzeichen = minuten < 0 ? "-" : "";
  const m = Math.abs(Math.round(minuten));
  return `${vorzeichen}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** 450 -> "7,50" (Dezimalstunden fuer Lohnabrechnung) */
export function dezimalStunden(minuten: number): string {
  return (Math.round((minuten / 60) * 100) / 100).toFixed(2).replace(".", ",");
}

/** CSV-Feld fuer Excel (Semikolon, Anfuehrungszeichen verdoppelt). */
export function csvFeld(wert: string | number | null | undefined): string {
  const text = String(wert ?? "");
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
