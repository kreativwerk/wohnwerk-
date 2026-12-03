-- Zimmer, das als ganze Wohnung an einen Mieter geht (Vertrag ohne Schlafplatz).
ALTER TABLE "Room" ADD COLUMN "ganzeWohnung" BOOLEAN NOT NULL DEFAULT false;
