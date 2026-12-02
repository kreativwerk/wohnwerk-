"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { audit } from "@/lib/audit";
import { isAdmin, requireZeitUser, ROLES } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { str } from "@/lib/form";
import { berlinZuDatum, bruttoMinuten, datumZuBerlin, gesetzlichePause, stundenText } from "@/lib/zeiterfassung";

function zurueck(ziel: string, art: "ok" | "fehler", text: string): never {
  const trenner = ziel.includes("?") ? "&" : "?";
  redirect(`${ziel}${trenner}${art}=${encodeURIComponent(text)}`);
}

/** Nur Pfade unter /zeit als Ruecksprung. */
function ruecksprung(formData: FormData): string {
  const ziel = str(formData, "zurueck");
  return /^\/zeit(\?[\w=&%-]*)?$/.test(ziel) ? ziel : "/zeit";
}

function pauseAus(formData: FormData): number | null {
  const roh = str(formData, "pause");
  if (roh === "") return null;
  const n = Number.parseInt(roh, 10);
  return Number.isFinite(n) && n >= 0 && n <= 600 ? n : null;
}

/** "07:30–16:00, Pause 30" - fuer die Aenderungsspur. */
function stand(beginn: Date, ende: Date | null, pause: number): string {
  const b = datumZuBerlin(beginn);
  return `${b.tag} ${b.uhrzeit}–${ende ? datumZuBerlin(ende).uhrzeit : "offen"}, Pause ${pause} Min.`;
}

/** Kommen: neuen Block beginnen - nur, wenn keiner mehr offen ist. */
export async function kommen(formData: FormData) {
  const user = await requireZeitUser();
  const ziel = ruecksprung(formData);
  const offen = await prisma.zeiteintrag.findFirst({ where: { userId: user.id, ende: null } });
  if (offen) zurueck(ziel, "fehler", "Sie sind bereits eingestempelt.");
  const notiz = str(formData, "notiz").slice(0, 500) || null;
  await prisma.zeiteintrag.create({
    data: { userId: user.id, beginn: new Date(), quelle: "stempel", erstelltVon: user.email, notiz },
  });
  await audit(user.email, "kommen", "Zeiteintrag", user.id, null);
  revalidatePath("/zeit");
  zurueck(ziel, "ok", "Eingestempelt. Guten Start!");
}

/** Gehen: offenen Block schliessen; ohne Angabe gilt die gesetzliche Mindestpause. */
export async function gehen(formData: FormData) {
  const user = await requireZeitUser();
  const ziel = ruecksprung(formData);
  const offen = await prisma.zeiteintrag.findFirst({ where: { userId: user.id, ende: null }, orderBy: { beginn: "desc" } });
  if (!offen) zurueck(ziel, "fehler", "Sie sind nicht eingestempelt.");
  const ende = new Date();
  const pause = pauseAus(formData) ?? gesetzlichePause(bruttoMinuten(offen.beginn, ende));
  const notiz = str(formData, "notiz").slice(0, 500);
  await prisma.zeiteintrag.update({
    where: { id: offen.id },
    data: { ende, pauseMinuten: pause, ...(notiz ? { notiz } : {}) },
  });
  await audit(user.email, "gehen", "Zeiteintrag", offen.id, `Pause ${pause} Min.`);
  revalidatePath("/zeit");
  const netto = Math.max(0, bruttoMinuten(offen.beginn, ende) - pause);
  zurueck(ziel, "ok", `Ausgestempelt – heute ${stundenText(netto)} Std. gearbeitet.`);
}

/**
 * Verwaltung: Eintrag nachtragen oder aendern. Der alte Stand bleibt als
 * Aenderungsspur am Eintrag stehen, wer geaendert hat ebenfalls.
 */
export async function zeitSpeichern(formData: FormData) {
  const user = await requireZeitUser();
  const ziel = ruecksprung(formData);
  if (!isAdmin(user)) zurueck(ziel, "fehler", "Nur die Verwaltung kann Zeiten nachtragen oder ändern.");

  const id = str(formData, "id");
  const tag = str(formData, "tag");
  const beginn = berlinZuDatum(tag, str(formData, "von"));
  const bisText = str(formData, "bis");
  let ende = bisText ? berlinZuDatum(tag, bisText) : null;
  if (!beginn) zurueck(ziel, "fehler", "Bitte Datum und Beginn angeben.");
  if (bisText && !ende) zurueck(ziel, "fehler", "Die Uhrzeit für das Ende ist ungültig.");
  // Ende vor Beginn: Nachtschicht ueber Mitternacht.
  if (ende && ende <= beginn) ende = new Date(ende.getTime() + 24 * 60 * 60 * 1000);
  if (ende && bruttoMinuten(beginn, ende) > 16 * 60) zurueck(ziel, "fehler", "Ein Eintrag darf höchstens 16 Stunden lang sein.");
  const pause = pauseAus(formData) ?? (ende ? gesetzlichePause(bruttoMinuten(beginn, ende)) : 0);
  const notiz = str(formData, "notiz").slice(0, 500) || null;

  if (id) {
    const alt = await prisma.zeiteintrag.findUnique({ where: { id } });
    if (!alt) zurueck(ziel, "fehler", "Eintrag nicht gefunden.");
    await prisma.zeiteintrag.update({
      where: { id },
      data: {
        beginn,
        ende,
        pauseMinuten: pause,
        notiz,
        geaendertVon: user.email,
        geaendertAm: new Date(),
        vorher: stand(alt.beginn, alt.ende, alt.pauseMinuten),
      },
    });
    await audit(user.email, "update", "Zeiteintrag", id, `${stand(alt.beginn, alt.ende, alt.pauseMinuten)} → ${stand(beginn, ende, pause)}`);
    revalidatePath("/zeit");
    zurueck(ziel, "ok", "Eintrag geändert.");
  }

  const fuer = str(formData, "userId");
  const mitarbeiter = await prisma.user.findUnique({ where: { id: fuer } });
  if (!mitarbeiter || !mitarbeiter.active || (mitarbeiter.role !== ROLES.MITARBEITER && mitarbeiter.role !== ROLES.ADMIN)) {
    zurueck(ziel, "fehler", "Bitte einen Mitarbeiter wählen.");
  }
  const angelegt = await prisma.zeiteintrag.create({
    data: { userId: fuer, beginn, ende, pauseMinuten: pause, notiz, quelle: "nachgetragen", erstelltVon: user.email },
  });
  await audit(user.email, "create", "Zeiteintrag", angelegt.id, `${mitarbeiter.name}: ${stand(beginn, ende, pause)}`);
  revalidatePath("/zeit");
  zurueck(ziel, "ok", `Zeit für ${mitarbeiter.name} nachgetragen.`);
}

export async function zeitLoeschen(formData: FormData) {
  const user = await requireZeitUser();
  const ziel = ruecksprung(formData);
  if (!isAdmin(user)) zurueck(ziel, "fehler", "Nur die Verwaltung kann Einträge löschen.");
  const id = str(formData, "id");
  const alt = await prisma.zeiteintrag.findUnique({ where: { id }, include: { user: { select: { name: true } } } });
  if (!alt) zurueck(ziel, "fehler", "Eintrag nicht gefunden.");
  await prisma.zeiteintrag.delete({ where: { id } });
  await audit(user.email, "delete", "Zeiteintrag", id, `${alt.user.name}: ${stand(alt.beginn, alt.ende, alt.pauseMinuten)}`);
  revalidatePath("/zeit");
  zurueck(ziel, "ok", "Eintrag gelöscht.");
}
