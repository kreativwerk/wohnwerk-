-- Mit der Miete an den Vermieter verrechnete Betraege (z. B. eine von uns
-- bezahlte Reparaturrechnung, die der Vermieter uebernimmt). Zaehlen beim
-- Abgleich wie eine Zahlung fuer den genannten Monat.
CREATE TABLE "ObjektmieteVerrechnung" (
    "id" TEXT NOT NULL,
    "objektmieteId" TEXT NOT NULL,
    "jahr" INTEGER NOT NULL,
    "monat" INTEGER NOT NULL,
    "betragCents" INTEGER NOT NULL,
    "grund" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ObjektmieteVerrechnung_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ObjektmieteVerrechnung_objektmieteId_idx" ON "ObjektmieteVerrechnung"("objektmieteId");

ALTER TABLE "ObjektmieteVerrechnung" ADD CONSTRAINT "ObjektmieteVerrechnung_objektmieteId_fkey" FOREIGN KEY ("objektmieteId") REFERENCES "Objektmiete"("id") ON DELETE CASCADE ON UPDATE CASCADE;
