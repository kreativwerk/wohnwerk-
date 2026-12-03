/**
 * Vertragstext je Vertrag: Die Texte aus den Einstellungen sind fuer den
 * Normalfall (Schlafplatz im Zimmer, Kaution 470 €, unbefristet)
 * geschrieben. Hier wird daraus der Text fuer genau diesen Mieter:
 * vereinbarte Kaution, ganze Wohnung statt Schlafplatz, Befristung.
 */

import { kautionsKlauseln } from "./kaution-klausel";

export const INTRO_WOHNUNG =
  "Zwischen dem Vermieter und dem Mieter wird folgender Mietvertrag für Wohnraum über die unten bezeichnete möblierte Wohnung geschlossen.";
export const KLAUSEL1_WOHNUNG =
  "1. Mietgegenstand: Überlassen wird die oben bezeichnete Wohnung mit allen Räumen, Küche und Bad zur alleinigen Nutzung durch den Mieter.";

function datumText(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
}

export function befristungsKlausel(nummer: number, ende: Date): string {
  return `${nummer}. Befristung und Verlängerung: Das Mietverhältnis ist bis zum ${datumText(ende)} befristet. Eine Verlängerung ist nach Absprache möglich und wird in Textform vereinbart. Das Recht zur Kündigung mit der vereinbarten Frist bleibt unberührt.`;
}

export function vertragstexte(p: {
  intro: string;
  clauses: string;
  depositCents: number;
  ganzeWohnung?: boolean;
  endDate?: Date | null;
}): { intro: string; clauses: string } {
  let intro = p.intro;
  let clauses = kautionsKlauseln(p.clauses, p.depositCents);

  if (p.ganzeWohnung) {
    intro = INTRO_WOHNUNG;
    clauses = clauses
      .split("\n")
      .map((zeile) => {
        if (/^\s*1\.\s*Mietgegenstand\s*:/.test(zeile)) return KLAUSEL1_WOHNUNG + (zeile.endsWith("\r") ? "\r" : "");
        return zeile
          .replace(/des Schlafplatzes/g, "der Wohnung")
          .replace(/Der Schlafplatz/g, "Die Wohnung")
          .replace(/der Schlafplatz/g, "die Wohnung")
          .replace(/den Schlafplatz/g, "die Wohnung");
      })
      .join("\n");
  }

  if (p.endDate) {
    const zeilen = clauses.split("\n").filter((z) => z.trim());
    const letzte = zeilen.reduce((max, z) => Math.max(max, Number(/^\s*(\d+)\./.exec(z)?.[1] ?? 0)), 0);
    clauses = `${clauses.replace(/\s+$/, "")}${clauses.includes("\r\n") ? "\r\n" : "\n"}${befristungsKlausel(letzte + 1, p.endDate)}`;
  }

  return { intro, clauses };
}
