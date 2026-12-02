import { getInternerUser, ROLES } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { lohnSumme, renderLohnPdf, type LohnMitarbeiter } from "@/lib/zeit-lohn-pdf";
import { csvFeld, datumZuBerlin, dezimalStunden, monatsGrenzen, nettoMinuten, stundenText } from "@/lib/zeiterfassung";

/**
 * Arbeitszeiten aller Mitarbeiter eines Monats fuer die Lohnabrechnung -
 * fuer Verwaltung und Steuerberater. ?monat=2026-12&format=pdf|csv
 */
export async function GET(request: Request) {
  if (!(await getInternerUser())) return new Response("Nicht angemeldet", { status: 401 });

  const url = new URL(request.url);
  const monat = url.searchParams.get("monat") ?? "";
  const grenzen = monatsGrenzen(monat);
  if (!grenzen) return new Response("Monat fehlt (JJJJ-MM)", { status: 400 });
  const format = url.searchParams.get("format") === "csv" ? "csv" : "pdf";

  // Alle Mitarbeiter-Konten, dazu Verwaltungskonten mit Zeiten im Monat.
  const nutzer = await prisma.user.findMany({
    where: {
      OR: [
        { role: ROLES.MITARBEITER },
        { role: ROLES.ADMIN, zeiten: { some: { beginn: { gte: grenzen.von, lt: grenzen.bis } } } },
      ],
    },
    select: {
      name: true,
      active: true,
      zeiten: { where: { beginn: { gte: grenzen.von, lt: grenzen.bis } }, orderBy: { beginn: "asc" } },
    },
    orderBy: { name: "asc" },
  });
  // Deaktivierte Konten nur, wenn sie im Monat noch gearbeitet haben.
  const mitarbeiter: LohnMitarbeiter[] = nutzer
    .filter((n) => n.active || n.zeiten.length > 0)
    .map((n) => ({
      name: n.name,
      eintraege: n.zeiten.map((z) => ({
        beginn: z.beginn,
        ende: z.ende,
        pauseMinuten: z.pauseMinuten,
        notiz: z.notiz,
        quelle: z.quelle,
        geaendert: Boolean(z.geaendertAm),
      })),
    }));

  const [j, m] = monat.split("-").map(Number);
  const monatText = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(j, m - 1, 1)));

  if (format === "csv") {
    const zeilen = [["Mitarbeiter", "Datum", "Kommen", "Gehen", "Pause (Min.)", "Arbeitszeit (Std:Min)", "Arbeitszeit (Std. dezimal)", "Notiz", "Quelle", "Geändert"].join(";")];
    for (const ma of mitarbeiter) {
      for (const e of ma.eintraege) {
        const b = datumZuBerlin(e.beginn);
        const en = e.ende ? datumZuBerlin(e.ende) : null;
        const netto = nettoMinuten(e.beginn, e.ende, e.pauseMinuten);
        zeilen.push(
          [ma.name, b.tag.split("-").reverse().join("."), b.uhrzeit, en?.uhrzeit ?? "läuft", e.pauseMinuten, stundenText(netto), dezimalStunden(netto), e.notiz, e.quelle, e.geaendert ? "ja" : ""]
            .map(csvFeld)
            .join(";"),
        );
      }
      const s = lohnSumme(ma);
      zeilen.push([`Summe ${ma.name}`, `${s.tage} Tage`, "", "", "", stundenText(s.minuten), dezimalStunden(s.minuten), "", "", ""].map(csvFeld).join(";"));
    }
    return new Response("﻿" + zeilen.join("\r\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="Arbeitszeiten-${monat}.csv"`,
        "cache-control": "private, no-store",
      },
    });
  }

  const settings = await getSettings();
  const pdf = await renderLohnPdf({
    monatText,
    firma: settings.companyName || "Wohnwerk",
    erstellt: new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" }).format(new Date()),
    mitarbeiter,
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="Arbeitszeiten-${monat}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
