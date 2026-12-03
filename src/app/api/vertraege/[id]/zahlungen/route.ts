import { getInternerUser } from "@/lib/auth";
import { buildContractData, loadContract } from "@/lib/contract";
import { zahlungsuebersichtZumVertrag } from "@/lib/zahlungsseite";

/** Zahlungsuebersicht einzeln (was sofort, was monatlich) - fuer die Verwaltung. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (!(await getInternerUser())) return new Response("Nicht angemeldet", { status: 401 });
  const { id } = await context.params;
  const contract = await loadContract({ id });
  if (!contract) return new Response("Vertrag nicht gefunden", { status: 404 });
  const pdf = await zahlungsuebersichtZumVertrag(await buildContractData(contract));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="Zahlungsuebersicht-${contract.contractNumber}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
