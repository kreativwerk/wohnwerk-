import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { euroText } from "./kaution-klausel";
import { LOGO_HELL_PNG_BASE64, LOGO_HELL_SEITENVERHAELTNIS } from "./logo-png";
import { LIBERATION_SANS_BOLD, LIBERATION_SANS_REGULAR } from "./schriften/liberation-sans";

const BREITE = 595.28;
const HOEHE = 841.89;
const RAND = 56;
const GRUEN = rgb(0.165, 0.337, 0.329);
const GRAU = rgb(0.38, 0.42, 0.42);
const DUNKEL = rgb(0.086, 0.125, 0.122);
const FLAECHE = rgb(0.95, 0.965, 0.96);
const AKZENT = rgb(0.85, 0.36, 0.2);

export type ZahlungsPosten = { text: string; detail?: string; betragCents: number };

export type Zahlungsuebersicht = {
  mieter: string;
  vertragsnummer: string;
  objekt: string;
  /** Einmalig faellig, z. B. "bis zum Einzug am 16.12.2026" */
  sofort: { titel: string; posten: ZahlungsPosten[] };
  /** Danach monatlich - fehlt, wenn das Mietverhaeltnis im Einzugsmonat endet */
  laufend: { titel: string; betragCents: number; text: string } | null;
  bank: { empfaenger: string; iban: string; bic?: string; bank?: string };
  verwendungszweck: string;
};

/** Ein Blatt fuer den Mieter: was jetzt sofort und was danach monatlich zu zahlen ist. */
export async function renderZahlungsuebersicht(z: Zahlungsuebersicht): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const normal = await doc.embedFont(Buffer.from(LIBERATION_SANS_REGULAR, "base64"), { subset: true });
  const fett = await doc.embedFont(Buffer.from(LIBERATION_SANS_BOLD, "base64"), { subset: true });
  const logo = await doc.embedPng(Buffer.from(LOGO_HELL_PNG_BASE64, "base64"));
  doc.setTitle(`Zahlungsübersicht ${z.mieter}`);

  const seite: PDFPage = doc.addPage([BREITE, HOEHE]);
  const innen = BREITE - 2 * RAND;
  let y = HOEHE;
  const text = (t: string, x: number, g: number, schrift: PDFFont = normal, farbe = DUNKEL) =>
    seite.drawText(t, { x, y: y - g, size: g, font: schrift, color: farbe });
  const rechts = (t: string, g: number, schrift: PDFFont = normal, farbe = DUNKEL) =>
    seite.drawText(t, { x: RAND + innen - 12 - schrift.widthOfTextAtSize(t, g), y: y - g, size: g, font: schrift, color: farbe });

  // Kopf
  seite.drawRectangle({ x: 0, y: HOEHE - 14, width: BREITE, height: 14, color: GRUEN });
  const lh = 28;
  seite.drawImage(logo, { x: BREITE - RAND - lh * LOGO_HELL_SEITENVERHAELTNIS, y: HOEHE - 40 - lh, width: lh * LOGO_HELL_SEITENVERHAELTNIS, height: lh });
  y = HOEHE - 44;
  text("Zahlungsübersicht", RAND, 22, fett, GRUEN);
  y -= 30;
  text(z.mieter, RAND, 11, fett);
  y -= 15;
  text(`${z.objekt} · Mietvertrag ${z.vertragsnummer}`, RAND, 9.5, normal, GRAU);
  y -= 30;

  // 1. Jetzt sofort
  const summe = z.sofort.posten.reduce((s, p) => s + p.betragCents, 0);
  const postenHoehe = (p: ZahlungsPosten) => (p.detail ? 34 : 22);
  const hoehe1 = 36 + z.sofort.posten.reduce((s, p) => s + postenHoehe(p), 0) + 42;
  const oben1 = y;
  seite.drawRectangle({ x: RAND, y: y - hoehe1, width: innen, height: hoehe1, color: FLAECHE });
  seite.drawRectangle({ x: RAND, y: y - hoehe1, width: 5, height: hoehe1, color: AKZENT });
  y -= 12;
  text(`1.  Jetzt sofort zahlen – ${z.sofort.titel}`, RAND + 16, 12, fett, AKZENT);
  y -= 26;
  for (const p of z.sofort.posten) {
    text(p.text, RAND + 16, 10.5);
    rechts(euroText(p.betragCents), 10.5);
    if (p.detail) {
      y -= 14;
      text(p.detail, RAND + 16, 8.5, normal, GRAU);
      y -= 20;
    } else y -= 22;
  }
  seite.drawLine({ start: { x: RAND + 16, y }, end: { x: RAND + innen - 12, y }, thickness: 0.8, color: DUNKEL });
  y -= 10;
  text("Zusammen", RAND + 16, 12, fett);
  rechts(euroText(summe), 13, fett, AKZENT);
  y = oben1 - hoehe1 - 16;

  // 2. Danach monatlich
  if (z.laufend) {
    // Text umbrechen, damit er nie in den Betrag rechts laeuft.
    const zeilen: string[] = [];
    let zeile = "";
    for (const wort of z.laufend.text.split(" ")) {
      const probe = zeile ? `${zeile} ${wort}` : wort;
      if (normal.widthOfTextAtSize(probe, 10.5) > innen - 130 && zeile) {
        zeilen.push(zeile);
        zeile = wort;
      } else zeile = probe;
    }
    zeilen.push(zeile);
    const hoehe2 = 48 + zeilen.length * 14;
    const oben2 = y;
    seite.drawRectangle({ x: RAND, y: y - hoehe2, width: innen, height: hoehe2, color: FLAECHE });
    seite.drawRectangle({ x: RAND, y: y - hoehe2, width: 5, height: hoehe2, color: GRUEN });
    y -= 12;
    text(`2.  Danach jeden Monat – ${z.laufend.titel}`, RAND + 16, 12, fett, GRUEN);
    y -= 24;
    rechts(euroText(z.laufend.betragCents), 13, fett, GRUEN);
    for (const zl of zeilen) {
      text(zl, RAND + 16, 10.5);
      y -= 14;
    }
    y = oben2 - hoehe2 - 22;
  }

  // Bankverbindung
  text("Bitte überweisen an", RAND, 12, fett, GRUEN);
  y -= 22;
  const zeile = (k: string, v: string, hervor = false) => {
    text(k, RAND, 10, normal, GRAU);
    text(v, RAND + 130, hervor ? 12 : 10.5, hervor ? fett : normal, hervor ? AKZENT : DUNKEL);
    y -= hervor ? 22 : 18;
  };
  zeile("Empfänger", z.bank.empfaenger);
  zeile("IBAN", z.bank.iban.replace(/(.{4})/g, "$1 ").trim());
  if (z.bank.bic) zeile("BIC", z.bank.bic);
  if (z.bank.bank) zeile("Bank", z.bank.bank);
  zeile("Verwendungszweck", z.verwendungszweck, true);
  y -= 6;
  const hinweise = [
    "Bitte immer genau diesen Verwendungszweck angeben – dann wird die Zahlung automatisch richtig zugeordnet.",
    "Einen Dauerauftrag zum 1. eines Monats einrichten, dann ist die Miete immer pünktlich.",
    "Bleibt eine Miete aus, wird sie mit der Kaution verrechnet; die Kaution ist danach wieder aufzufüllen.",
  ];
  for (const h of hinweise) {
    text(`•  ${h}`, RAND, 9, normal, GRAU);
    y -= 14;
  }

  return Buffer.from(await doc.save());
}
