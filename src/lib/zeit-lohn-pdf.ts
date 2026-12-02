import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { LIBERATION_SANS_BOLD, LIBERATION_SANS_REGULAR } from "./schriften/liberation-sans";
import { datumZuBerlin, dezimalStunden, nettoMinuten, stundenText } from "./zeiterfassung";

const BREITE = 595.28;
const HOEHE = 841.89;
const RAND = 48;
const DUNKEL = rgb(0.086, 0.125, 0.122);
const GRAU = rgb(0.38, 0.42, 0.42);
const GRUEN = rgb(0.165, 0.337, 0.329);
const STREIFEN = rgb(0.955, 0.965, 0.965);
const LINIE = rgb(0.78, 0.81, 0.81);

export type LohnEintrag = { beginn: Date; ende: Date | null; pauseMinuten: number; notiz: string | null; quelle: string; geaendert: boolean };
export type LohnMitarbeiter = { name: string; eintraege: LohnEintrag[] };

export function lohnSumme(m: LohnMitarbeiter): { minuten: number; tage: number; offen: number } {
  return {
    minuten: m.eintraege.reduce((s, e) => s + nettoMinuten(e.beginn, e.ende, e.pauseMinuten), 0),
    tage: new Set(m.eintraege.map((e) => datumZuBerlin(e.beginn).tag)).size,
    offen: m.eintraege.filter((e) => !e.ende).length,
  };
}

/**
 * Arbeitszeitnachweis fuer die Lohnabrechnung: Seite 1 Uebersicht aller
 * Mitarbeiter, danach je Mitarbeiter ein Stundenzettel mit allen Tagen.
 */
export async function renderLohnPdf(p: { monatText: string; firma: string; erstellt: string; mitarbeiter: LohnMitarbeiter[] }): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const normal = await doc.embedFont(Buffer.from(LIBERATION_SANS_REGULAR, "base64"), { subset: true });
  const fett = await doc.embedFont(Buffer.from(LIBERATION_SANS_BOLD, "base64"), { subset: true });
  doc.setTitle(`Arbeitszeiten ${p.monatText}`);
  doc.setAuthor(p.firma);

  let seite: PDFPage = doc.addPage([BREITE, HOEHE]);
  let y = HOEHE - RAND;
  const text = (t: string, x: number, g: number, schrift: PDFFont = normal, farbe = DUNKEL) =>
    seite.drawText(t, { x, y: y - g, size: g, font: schrift, color: farbe });
  const rechts = (t: string, xRechts: number, g: number, schrift: PDFFont = normal, farbe = DUNKEL) =>
    seite.drawText(t, { x: xRechts - schrift.widthOfTextAtSize(t, g), y: y - g, size: g, font: schrift, color: farbe });
  const kuerzen = (t: string, schrift: PDFFont, g: number, breite: number) => {
    if (schrift.widthOfTextAtSize(t, g) <= breite) return t;
    let s = t;
    while (s.length > 1 && schrift.widthOfTextAtSize(`${s}…`, g) > breite) s = s.slice(0, -1);
    return `${s}…`;
  };
  const fuss = () => {
    seite.drawText(`${p.firma} · Arbeitszeitnachweis ${p.monatText} · erstellt ${p.erstellt}`, { x: RAND, y: 24, size: 7, font: normal, color: GRAU });
  };
  const kopf = (titel: string, unter: string) => {
    seite.drawRectangle({ x: 0, y: HOEHE - 10, width: BREITE, height: 10, color: GRUEN });
    y = HOEHE - RAND;
    text(titel, RAND, 17, fett, GRUEN);
    y -= 22;
    text(unter, RAND, 9.5, normal, GRAU);
    y -= 22;
  };

  // --- Seite 1: Uebersicht --------------------------------------------------
  kopf(`Arbeitszeiten ${p.monatText}`, `${p.firma} · Übersicht für die Lohnabrechnung`);
  const spalten = { name: RAND, tage: RAND + 260, std: RAND + 360, dez: BREITE - RAND };
  text("Mitarbeiter", spalten.name, 8.5, fett, GRAU);
  rechts("Arbeitstage", spalten.tage + 50, 8.5, fett, GRAU);
  rechts("Stunden (Std:Min)", spalten.std + 60, 8.5, fett, GRAU);
  rechts("Stunden (dezimal)", spalten.dez, 8.5, fett, GRAU);
  y -= 14;
  seite.drawLine({ start: { x: RAND, y }, end: { x: BREITE - RAND, y }, thickness: 0.8, color: DUNKEL });
  y -= 4;
  let gesamt = 0;
  p.mitarbeiter.forEach((m, i) => {
    const s = lohnSumme(m);
    gesamt += s.minuten;
    if (i % 2 === 0) seite.drawRectangle({ x: RAND - 4, y: y - 18, width: BREITE - 2 * RAND + 8, height: 18, color: STREIFEN });
    y -= 4;
    text(kuerzen(m.name, normal, 10, 250) + (s.offen ? "  (noch eingestempelt)" : ""), spalten.name, 10);
    rechts(String(s.tage), spalten.tage + 50, 10);
    rechts(stundenText(s.minuten), spalten.std + 60, 10);
    rechts(dezimalStunden(s.minuten), spalten.dez, 10, fett);
    y -= 14;
  });
  seite.drawLine({ start: { x: RAND, y }, end: { x: BREITE - RAND, y }, thickness: 0.8, color: DUNKEL });
  y -= 6;
  text("Summe", spalten.name, 10, fett);
  rechts(stundenText(gesamt), spalten.std + 60, 10, fett);
  rechts(dezimalStunden(gesamt), spalten.dez, 10, fett);
  y -= 30;
  text("Arbeitszeit = Kommen bis Gehen abzüglich Pause. Ohne angegebene Pause gilt die gesetzliche Mindestpause nach § 4 ArbZG.", RAND, 8, normal, GRAU);
  y -= 11;
  text("Je Mitarbeiter folgt ein Stundenzettel mit allen Tagen. Nachgetragene oder geänderte Einträge sind gekennzeichnet.", RAND, 8, normal, GRAU);
  fuss();

  // --- je Mitarbeiter ein Stundenzettel -------------------------------------
  const sp = { tag: RAND, von: RAND + 78, bis: RAND + 128, pause: RAND + 210, netto: RAND + 270, notiz: RAND + 285 };
  for (const m of p.mitarbeiter) {
    seite = doc.addPage([BREITE, HOEHE]);
    const s = lohnSumme(m);
    kopf(`Stundenzettel ${m.name}`, `${p.monatText} · ${s.tage} Arbeitstag(e) · ${stundenText(s.minuten)} Std. (${dezimalStunden(s.minuten)} h)`);
    const tabellenkopf = () => {
      text("Datum", sp.tag, 8.5, fett, GRAU);
      text("Kommen", sp.von, 8.5, fett, GRAU);
      text("Gehen", sp.bis, 8.5, fett, GRAU);
      rechts("Pause", sp.pause, 8.5, fett, GRAU);
      rechts("Arbeitszeit", sp.netto, 8.5, fett, GRAU);
      text("Notiz", sp.notiz, 8.5, fett, GRAU);
      y -= 14;
      seite.drawLine({ start: { x: RAND, y }, end: { x: BREITE - RAND, y }, thickness: 0.8, color: DUNKEL });
      y -= 3;
    };
    tabellenkopf();
    if (m.eintraege.length === 0) {
      y -= 4;
      text("Keine Einträge in diesem Monat.", RAND, 9.5, normal, GRAU);
      y -= 14;
    }
    m.eintraege.forEach((e, i) => {
      if (y < 110) {
        fuss();
        seite = doc.addPage([BREITE, HOEHE]);
        kopf(`Stundenzettel ${m.name} (Fortsetzung)`, p.monatText);
        tabellenkopf();
      }
      const b = datumZuBerlin(e.beginn);
      const en = e.ende ? datumZuBerlin(e.ende) : null;
      if (i % 2 === 0) seite.drawRectangle({ x: RAND - 4, y: y - 16, width: BREITE - 2 * RAND + 8, height: 16, color: STREIFEN });
      y -= 3.5;
      const [jj, mm, tt] = b.tag.split("-");
      const wt = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][new Date(Date.UTC(+jj, +mm - 1, +tt)).getUTCDay()];
      text(`${wt} ${tt}.${mm}.${jj}`, sp.tag, 9);
      text(b.uhrzeit, sp.von, 9);
      text(en ? `${en.uhrzeit}${en.tag !== b.tag ? " (+1)" : ""}` : "läuft", sp.bis, 9);
      rechts(`${e.pauseMinuten} Min.`, sp.pause, 9);
      rechts(e.ende ? stundenText(nettoMinuten(e.beginn, e.ende, e.pauseMinuten)) : "–", sp.netto, 9, fett);
      const hinweis = [e.quelle === "nachgetragen" ? "nachgetragen" : "", e.geaendert ? "geändert" : ""].filter(Boolean).join(", ");
      const notiz = [e.notiz ?? "", hinweis ? `(${hinweis})` : ""].filter(Boolean).join(" ");
      text(kuerzen(notiz, normal, 8.5, BREITE - RAND - sp.notiz), sp.notiz, 8.5, normal, GRAU);
      y -= 12.5;
    });
    seite.drawLine({ start: { x: RAND, y }, end: { x: BREITE - RAND, y }, thickness: 0.8, color: DUNKEL });
    y -= 6;
    text("Summe Monat", sp.tag, 10, fett);
    rechts(`${stundenText(s.minuten)} Std.`, sp.netto, 10, fett);
    text(`= ${dezimalStunden(s.minuten)} h`, sp.notiz, 10, fett);

    // Bestaetigung - optional, fuer die Akte.
    y -= 60;
    const halb = (BREITE - 2 * RAND - 30) / 2;
    seite.drawLine({ start: { x: RAND, y }, end: { x: RAND + halb, y }, thickness: 0.6, color: DUNKEL });
    seite.drawLine({ start: { x: RAND + halb + 30, y }, end: { x: BREITE - RAND, y }, thickness: 0.6, color: DUNKEL });
    y -= 3;
    text("Datum, Unterschrift Mitarbeiter", RAND, 7.5, normal, GRAU);
    text("Datum, Unterschrift Arbeitgeber", RAND + halb + 30, 7.5, normal, GRAU);
    fuss();
  }

  return Buffer.from(await doc.save());
}
