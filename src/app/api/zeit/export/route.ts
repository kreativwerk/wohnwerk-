import { getSessionUser, isAdmin, istMitarbeiter } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { csvFeld, datumZuBerlin, dezimalStunden, monatsGrenzen, nettoMinuten, stundenText } from "@/lib/zeiterfassung";

/**
 * Monatsliste als CSV (Excel, Semikolon) - fuer Lohnabrechnung und Ablage.
 * Mitarbeiter bekommen nur ihre eigenen Zeiten.
 */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user || (!isAdmin(user) && !istMitarbeiter(user))) return new Response("Nicht angemeldet", { status: 401 });

  const url = new URL(request.url);
  const monat = url.searchParams.get("monat") ?? "";
  const grenzen = monatsGrenzen(monat);
  if (!grenzen) return new Response("Monat fehlt (JJJJ-MM)", { status: 400 });
  const werId = isAdmin(user) ? url.searchParams.get("wer") || user.id : user.id;
  const wer = await prisma.user.findUnique({ where: { id: werId }, select: { name: true } });
  if (!wer) return new Response("Mitarbeiter nicht gefunden", { status: 404 });

  const eintraege = await prisma.zeiteintrag.findMany({
    where: { userId: werId, beginn: { gte: grenzen.von, lt: grenzen.bis } },
    orderBy: { beginn: "asc" },
  });
  const zeilen = [["Mitarbeiter", "Datum", "Kommen", "Gehen", "Pause (Min.)", "Arbeitszeit (Std:Min)", "Arbeitszeit (Std. dezimal)", "Notiz", "Quelle", "Geändert von", "Vorher"].join(";")];
  let summe = 0;
  for (const e of eintraege) {
    const b = datumZuBerlin(e.beginn);
    const en = e.ende ? datumZuBerlin(e.ende) : null;
    const netto = nettoMinuten(e.beginn, e.ende, e.pauseMinuten);
    summe += netto;
    zeilen.push(
      [wer.name, b.tag.split("-").reverse().join("."), b.uhrzeit, en?.uhrzeit ?? "läuft", e.pauseMinuten, stundenText(netto), dezimalStunden(netto), e.notiz, e.quelle, e.geaendertVon, e.vorher]
        .map(csvFeld)
        .join(";"),
    );
  }
  zeilen.push(["Summe", "", "", "", "", stundenText(summe), dezimalStunden(summe), "", "", "", ""].map(csvFeld).join(";"));

  const name = `Zeiten ${wer.name} ${monat}`.replace(/[^\p{L}\p{N} -]+/gu, "");
  return new Response("﻿" + zeilen.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="Zeiten-${monat}.csv"; filename*=UTF-8''${encodeURIComponent(name)}.csv`,
      "cache-control": "private, no-store",
    },
  });
}
