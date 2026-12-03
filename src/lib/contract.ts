import "server-only";

import { prisma } from "./db";
import { getSettings } from "./settings";
import { formatDate } from "./dates";
import type { ContractData } from "./contract-pdf";
import { vertragstexte } from "./vertragstext";

export type ContractWithRelations = NonNullable<Awaited<ReturnType<typeof loadContract>>>;

export function loadContract(idOrToken: { id?: string; token?: string }) {
  return prisma.contract.findFirst({
    where: idOrToken.id ? { id: idOrToken.id } : { token: idOrToken.token },
    include: {
      tenancy: {
        include: {
          tenant: true,
          bed: { include: { room: { include: { property: true } } } },
        },
      },
      documents: true,
    },
  });
}

/**
 * Baut die Vertragsdaten aus Stammdaten und Einstellungen zusammen.
 * Ist der Vertrag bereits unterschrieben, gewinnt der gespeicherte Snapshot –
 * spaetere Aenderungen an den Einstellungen duerfen einen unterschriebenen
 * Vertrag nicht nachtraeglich veraendern.
 */
export async function buildContractData(
  contract: ContractWithRelations,
  options: { includeSignature?: boolean } = {},
): Promise<ContractData> {
  if (contract.snapshot) {
    try {
      const stored = JSON.parse(contract.snapshot) as ContractData;
      // Die Unterschrift der Hausverwaltung ist kein Vertragsinhalt, sondern
      // Ausstattung: Fehlt sie im aelteren Snapshot, kommt sie aus den
      // aktuellen Einstellungen.
      const settings = await getSettings();
      const landlordSignatureDataUrl = stored.landlordSignatureDataUrl ?? settings.landlordSignature ?? null;
      // Solange nicht unterschrieben ist, gelten die aktuellen Vertragstexte:
      // Wer die Kuendigungsfrist in den Einstellungen aendert, will sie auch
      // in den schon versendeten, noch offenen Vertraegen sehen. Ab der
      // Unterschrift friert der Snapshot alles ein.
      const texte = contract.signedAt
        ? {}
        : {
            ...vertragstexte({
              intro: settings.contractIntro,
              clauses: settings.contractClauses,
              depositCents: stored.depositCents,
              ganzeWohnung: contract.tenancy.bed.room.ganzeWohnung,
              endDate: stored.endDate ? new Date(stored.endDate) : null,
            }),
            ganzeWohnung: contract.tenancy.bed.room.ganzeWohnung,
            noticePeriod: settings.contractNoticePeriod,
            houseRules: contract.tenancy.bed.room.property.houseRulesUrl
              ? `${settings.contractHouseRules}\n\nHausordnung des Objekts: ${contract.tenancy.bed.room.property.houseRulesUrl}`
              : settings.contractHouseRules,
          };
      return {
        ...stored,
        ...texte,
        landlordSignatureDataUrl: landlordSignatureDataUrl || null,
        startDate: new Date(stored.startDate),
        endDate: stored.endDate ? new Date(stored.endDate) : null,
        signature:
          options.includeSignature && contract.signedAt
            ? {
                name: contract.signerName ?? "",
                signedAt: contract.signedAt,
                ip: contract.signerIp,
                dataUrl: contract.signatureData,
              }
            : null,
      };
    } catch {
      // Beschaedigter Snapshot: unten frisch aufbauen.
    }
  }

  const settings = await getSettings();
  const { tenancy } = contract;
  const { tenant, bed } = tenancy;
  const room = bed.room;
  const property = room.property;

  return {
    contractNumber: contract.contractNumber,

    landlordName: settings.companyName,
    landlordStreet: settings.companyStreet,
    landlordZip: settings.companyZip,
    landlordCity: settings.companyCity,
    landlordCountry: settings.companyCountry,
    landlordPhone: settings.companyPhone,
    landlordEmail: settings.companyEmail,
    landlordVatId: settings.companyVatId,
    bankName: settings.bankName,
    bankIban: settings.bankIban,
    bankHolder: settings.bankAccountHolder || "Wohnwerk GbR",
    bankBic: settings.bankBic,

    tenantName: `${tenant.firstName} ${tenant.lastName}`.trim(),
    tenantBirthDate: tenant.birthDate ? formatDate(tenant.birthDate) : null,
    tenantNationality: tenant.nationality,
    tenantIdNumber: tenant.idNumber,
    tenantStreet: tenant.street,
    tenantZip: tenant.zip,
    tenantCity: tenant.city,
    tenantCountry: tenant.country,
    tenantEmail: tenant.email,
    tenantPhone: tenant.phone,
    tenantCompany: tenant.company,

    propertyName: property.name,
    propertyStreet: property.street,
    propertyZip: property.zip,
    propertyCity: property.city,
    roomName: room.name,
    bedLabel: bed.label,

    startDate: tenancy.startDate,
    endDate: tenancy.endDate,
    monthlyRentCents: tenancy.monthlyRentCents,
    utilitiesCents: tenancy.utilitiesCents,
    depositCents: tenancy.depositCents,
    billingDay: tenancy.billingDay,
    reference: tenancy.reference,

    ...vertragstexte({
      intro: settings.contractIntro,
      clauses: settings.contractClauses,
      depositCents: tenancy.depositCents,
      ganzeWohnung: room.ganzeWohnung,
      endDate: tenancy.endDate,
    }),
    ganzeWohnung: room.ganzeWohnung,
    houseRules: property.houseRulesUrl
      ? `${settings.contractHouseRules}\n\nHausordnung des Objekts: ${property.houseRulesUrl}`
      : settings.contractHouseRules,
    noticePeriod: settings.contractNoticePeriod,
    landlordSignatureDataUrl: settings.landlordSignature || null,

    signature:
      options.includeSignature && contract.signedAt
        ? {
            name: contract.signerName ?? "",
            signedAt: contract.signedAt,
            ip: contract.signerIp,
            dataUrl: contract.signatureData,
          }
        : null,
  };
}

export function contractLink(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/vertrag/${token}`;
}
