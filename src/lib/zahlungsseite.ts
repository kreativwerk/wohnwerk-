import type { ContractData } from "./contract-pdf";
import { zahlungsplan } from "./zahlungsplan";
import { renderZahlungsuebersicht } from "./zahlungsuebersicht-pdf";

/**
 * Zahlungsuebersicht zu einem Vertrag - nur aus den Vertragsdaten, damit sie
 * zu genau dem Vertrag passt, den der Mieter liest oder unterschrieben hat.
 */
export async function zahlungsuebersichtZumVertrag(data: ContractData): Promise<Buffer> {
  const plan = zahlungsplan({
    startDate: new Date(data.startDate),
    endDate: data.endDate ? new Date(data.endDate) : null,
    monthlyRentCents: data.monthlyRentCents,
    depositCents: data.depositCents,
    billingDay: data.billingDay,
  });
  const lage = data.ganzeWohnung ? data.roomName : `${data.roomName}`;
  return renderZahlungsuebersicht({
    mieter: data.tenantName,
    vertragsnummer: data.contractNumber,
    objekt: [data.propertyStreet, `${data.propertyZip} ${data.propertyCity}`, lage].filter(Boolean).join(", "),
    sofort: { titel: plan.sofortTitel, posten: plan.posten },
    laufend: plan.laufend,
    bank: { empfaenger: data.bankHolder || "Wohnwerk GbR", iban: data.bankIban, bic: data.bankBic || undefined, bank: data.bankName || undefined },
    verwendungszweck: data.reference,
  });
}
