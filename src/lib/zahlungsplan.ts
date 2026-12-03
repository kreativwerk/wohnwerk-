/**
 * Was zahlt ein Mieter wann? Reine Rechnung ohne Datenbank - dieselbe
 * Tagesanteil-Regel wie bei den Forderungen (monatsanteil), damit
 * Zahlungsuebersicht und Buchhaltung dieselben Betraege nennen.
 */

import { monatsanteil } from "./mietanteil";
import type { ZahlungsPosten } from "./zahlungsuebersicht-pdf";

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

function tag(d: Date): string {
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;
}

function euro(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

export type Zahlungsplan = {
  sofortTitel: string;
  posten: ZahlungsPosten[];
  /** null, wenn das Mietverhaeltnis im Einzugsmonat schon endet */
  laufend: { titel: string; betragCents: number; text: string } | null;
};

export function zahlungsplan(t: {
  startDate: Date;
  endDate: Date | null;
  monthlyRentCents: number;
  depositCents: number;
  noDeposit?: boolean;
  billingDay: number;
}): Zahlungsplan {
  const jahr = t.startDate.getUTCFullYear();
  const monat = t.startDate.getUTCMonth() + 1;
  const anteil = monatsanteil({ startDate: t.startDate, endDate: t.endDate, monthlyRentCents: t.monthlyRentCents }, jahr, monat);

  const posten: ZahlungsPosten[] = [];
  if (t.depositCents > 0 && !t.noDeposit) posten.push({ text: "Kaution", betragCents: t.depositCents });
  posten.push({
    text: `Miete ${MONATE[monat - 1]} ${jahr}${anteil.partial ? " (anteilig)" : ""}`,
    detail: anteil.partial
      ? `${String(anteil.firstDay).padStart(2, "0")}.${String(monat).padStart(2, "0")}.–${String(anteil.lastDay).padStart(2, "0")}.${String(monat).padStart(2, "0")}.${jahr}: ${anteil.billedDays} Tage × ${euro(anteil.daily)}`
      : undefined,
    betragCents: anteil.amountCents,
  });

  const naechster = new Date(Date.UTC(jahr, monat, 1));
  const laeuftWeiter = !t.endDate || t.endDate >= naechster;
  const bisText = t.endDate ? ` (Mietende ${tag(t.endDate)})` : "";
  return {
    sofortTitel: `bis zum Einzug am ${tag(t.startDate)}`,
    posten,
    laufend: laeuftWeiter
      ? {
          titel: `ab 1. ${MONATE[naechster.getUTCMonth()]} ${naechster.getUTCFullYear()}`,
          betragCents: t.monthlyRentCents,
          text: `Miete pauschal inkl. Nebenkosten, jeweils bis zum ${t.billingDay}. des Monats im Voraus${bisText}`,
        }
      : null,
  };
}
