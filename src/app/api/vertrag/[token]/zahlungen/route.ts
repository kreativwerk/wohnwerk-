import { buildContractData, loadContract } from "@/lib/contract";
import { zahlungsuebersichtZumVertrag } from "@/lib/zahlungsseite";

/** Zahlungsuebersicht fuer den Mieter ueber seinen persoenlichen Link. */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const contract = await loadContract({ token });
  if (!contract || contract.status === "DRAFT" || contract.status === "CANCELLED") {
    return new Response("Vertrag nicht gefunden", { status: 404 });
  }
  const pdf = await zahlungsuebersichtZumVertrag(await buildContractData(contract));
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="Zahlungsuebersicht-${contract.contractNumber}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
