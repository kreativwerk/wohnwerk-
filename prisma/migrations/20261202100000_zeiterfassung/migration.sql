-- Zeiterfassung der Mitarbeiter: ein Eintrag je Arbeitsblock (Kommen bis Gehen).
CREATE TABLE "Zeiteintrag" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "beginn" TIMESTAMP(3) NOT NULL,
    "ende" TIMESTAMP(3),
    "pauseMinuten" INTEGER NOT NULL DEFAULT 0,
    "notiz" TEXT,
    "quelle" TEXT NOT NULL DEFAULT 'stempel',
    "erstelltVon" TEXT NOT NULL,
    "geaendertVon" TEXT,
    "geaendertAm" TIMESTAMP(3),
    "vorher" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Zeiteintrag_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Zeiteintrag_userId_beginn_idx" ON "Zeiteintrag"("userId", "beginn");

ALTER TABLE "Zeiteintrag" ADD CONSTRAINT "Zeiteintrag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
