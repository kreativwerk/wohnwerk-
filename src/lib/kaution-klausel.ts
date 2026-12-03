/**
 * Absatz 4 der Vertragsbedingungen nennt die Kaution. Der Text in den
 * Einstellungen steht mit dem Standardbetrag (470 €) da - im einzelnen
 * Vertrag muss dort aber der Betrag stehen, der fuer diesen Mieter
 * vereinbart ist. Sonst widerspricht sich der Vertrag selbst (Tabelle
 * oben: 650 €, Absatz 4: 470 €).
 */

/** Ein Euro-Betrag im deutschen Format, z. B. "470,00 €" oder "1.200,00 €". */
const BETRAG = /\d{1,3}(?:\.\d{3})*,\d{2}[\s ]?€/;

export const KEINE_KAUTION = "4. Kaution: Eine Kaution wird nicht vereinbart.";

/** 65000 -> "650,00 €" (normales Leerzeichen, wie im Vertragstext). */
export function euroText(cents: number): string {
  const [ganz, rest] = (Math.abs(cents) / 100).toFixed(2).split(".");
  return `${ganz.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${rest} €`;
}

/** Setzt in Absatz 4 ("4. Kaution: …") den vereinbarten Betrag ein. */
export function kautionsKlauseln(klauseln: string, depositCents: number): string {
  return klauseln
    .split("\n")
    .map((zeile) => {
      if (!/^\s*4\.\s*Kaution\s*:/.test(zeile)) return zeile;
      if (depositCents <= 0) return KEINE_KAUTION + (zeile.endsWith("\r") ? "\r" : "");
      return zeile.replace(BETRAG, euroText(depositCents));
    })
    .join("\n");
}

/** Betrag in einer Zeile finden und durch den Standard ersetzen - fuer den Vergleich mit dem Original. */
export function betragNormalisieren(zeile: string, standard = "470,00 €"): { normal: string; betrag: string | null } {
  const m = BETRAG.exec(zeile);
  return m ? { normal: zeile.replace(BETRAG, standard), betrag: m[0].replace(" ", " ") } : { normal: zeile, betrag: null };
}
