/**
 * Prüfungen für die Teile, in denen sich Fehler am teuersten rächen:
 * Beträge, Datumsformate und das Einlesen der Bankdateien.
 *
 *   npm test
 */

import assert from "node:assert/strict";

import { parseAmountToCents, formatCents, centsToInput } from "../src/lib/money";
import { parseBankDate, monthsBetween, fromDateInput } from "../src/lib/dates";
import { parseCsv, parseMt940, parseCamt053, parseStatement, parsePdfText, dedupeHash, decodeBuffer } from "../src/lib/bank";
import { contrastRatio, readTokens } from "../src/lib/contrast";
import { besterTreffer, nameAusTitel, namensAehnlichkeit } from "../src/lib/namen";
import { kontextText, liegtSeitTagen, naechsterStatus, sortiereTickets } from "../src/lib/tickets";
import { KAUTION_SPRACHEN, kautionText, kautionsSaldo, MAHN_SPRACHEN, ZAHLTAG, ibanLesbar, istMahnSprache, mahnungAlbanisch, mahnungText, fristInEinerWoche, rueckstandAlbanisch, rueckstandText, verwendungszweckGesamt, whatsappLink, whatsappNummer } from "../src/lib/mahnung";
import { anteilNotiz, monatsanteil, tagespauschale } from "../src/lib/mietanteil";
import { sortiereStockwerke, stockwerkRang } from "../src/lib/stockwerk";
import { belegDateiname, berlinTag, gleicheZahlung, qontoZuBuchung } from "../src/lib/qonto-umsatz";
import { mieterPasst, monateAusText, namensAbstand, nenntKaution, zuordnungPlanen, type ZuordnungsForderung } from "../src/lib/zuordnung";
import { adressSchluessel, bankAbschlussKopf, bankAbschlussPosten, istBankAbschluss, istKautionsRueckzahlung, istTelefonAbbuchung, telefonNummern, objektZurMietzahlung } from "../src/lib/eigenbeleg-regeln";
import { einzugAusText, rechnungsnummerAusText, absenderWoerter, adressenLesen, anhangBehalten, anhangTyp, antwortBetreff, betraegeAusText, datumAusText, istKuendigung, istRechnung, passendeAusgabe } from "../src/lib/postfach-regeln";
import { naechsteFaelligkeiten, tageBis, berlinMitternacht } from "../src/lib/faelligkeit";
import { einladungText, spracheAusNationalitaet, EINLADUNG_SPRACHEN } from "../src/lib/einladung";
import { vertragSprachenVollstaendig, vertragText } from "../src/lib/vertrag-sprache";
import { vertragsuebersetzung, vertragsuebersetzungVollstaendig } from "../src/lib/vertrag-uebersetzung";
import { faelligAm, feiertageBayern, monateMitZahlungen, nterWerktag, ostersonntag, passtZumVertrag, vertragsMonate, zahlungVerteilen } from "../src/lib/objektmiete";
import { renderWohnungsgeberbestaetigung } from "../src/lib/wohnungsgeber-pdf";
import { anredeZeile, codeMail, einladungMail } from "../src/lib/login-mails";
import { berlinZuDatum, datumZuBerlin, gesetzlichePause, monatsGrenzen, monatVerschieben, nettoMinuten, stundenText, dezimalStunden, csvFeld } from "../src/lib/zeiterfassung";
import { euroText, kautionsKlauseln, KEINE_KAUTION } from "../src/lib/kaution-klausel";
import { vertragstexte, INTRO_WOHNUNG, KLAUSEL1_WOHNUNG } from "../src/lib/vertragstext";
import { zahlungsplan } from "../src/lib/zahlungsplan";
import { renderZahlungsuebersicht } from "../src/lib/zahlungsuebersicht-pdf";
import { renderZusatzblaetter } from "../src/lib/zusatzblaetter-pdf";
import { zusatzTexte } from "../src/lib/zusatzblaetter-texte";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let failed = 0;
let passed = 0;

function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ok   ${name}`);
    })
    .catch((error) => {
      failed += 1;
      console.error(`  FAIL ${name}`);
      console.error(`       ${(error as Error).message}`);
    });
}

async function main() {
  console.log("\nBeträge");

  await test("deutsche Schreibweise", () => {
    assert.equal(parseAmountToCents("350,00"), 35000);
    assert.equal(parseAmountToCents("1.234,56"), 123456);
    assert.equal(parseAmountToCents("-1.234,56"), -123456);
    assert.equal(parseAmountToCents("1.234,56 €"), 123456);
  });

  await test("englische Schreibweise", () => {
    assert.equal(parseAmountToCents("1,234.56"), 123456);
    assert.equal(parseAmountToCents("1234.56"), 123456);
    assert.equal(parseAmountToCents("350.00"), 35000);
  });

  await test("Vorzeichen hinten und in Klammern", () => {
    assert.equal(parseAmountToCents("350,00-"), -35000);
    assert.equal(parseAmountToCents("(350,00)"), -35000);
    assert.equal(parseAmountToCents("+350,00"), 35000);
  });

  await test("Tausenderpunkt ohne Nachkommastellen", () => {
    assert.equal(parseAmountToCents("1.234"), 123400);
    assert.equal(parseAmountToCents("1,234"), 123400);
    assert.equal(parseAmountToCents("12,34"), 1234);
  });

  await test("unbrauchbare Eingaben", () => {
    assert.equal(parseAmountToCents(""), null);
    assert.equal(parseAmountToCents("keine Zahl"), null);
    assert.equal(parseAmountToCents(null), null);
  });

  await test("Ausgabeformate", () => {
    assert.equal(formatCents(35000).replace(/ /g, " "), "350,00 €");
    assert.equal(centsToInput(35000), "350,00");
    assert.equal(formatCents(null), "–");
  });

  console.log("\nDatumsangaben");

  await test("Bankformate", () => {
    assert.equal(parseBankDate("15.03.2026")?.toISOString().slice(0, 10), "2026-03-15");
    assert.equal(parseBankDate("15.03.26")?.toISOString().slice(0, 10), "2026-03-15");
    assert.equal(parseBankDate("2026-03-15")?.toISOString().slice(0, 10), "2026-03-15");
    assert.equal(parseBankDate("15/03/2026")?.toISOString().slice(0, 10), "2026-03-15");
    assert.equal(parseBankDate("Saldo"), null);
  });

  await test("Formularfeld", () => {
    assert.equal(fromDateInput("2026-03-15")?.toISOString(), "2026-03-15T00:00:00.000Z");
    assert.equal(fromDateInput(""), null);
    assert.equal(fromDateInput("kaputt"), null);
  });

  await test("Monatsreihe über den Jahreswechsel", () => {
    const months = monthsBetween(new Date(Date.UTC(2025, 10, 1)), new Date(Date.UTC(2026, 1, 1)));
    assert.deepEqual(months, [
      { year: 2025, month: 11 },
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
      { year: 2026, month: 2 },
    ]);
  });

  console.log("\nKontoauszüge");

  const sparkasse = [
    "Auftragskonto;Buchungstag;Valutadatum;Buchungstext;Verwendungszweck;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;BIC;Betrag;Waehrung",
    'DE02120300000000202051;01.03.2026;01.03.2026;GUTSCHRIFT;"Miete Maerz WW-2026-0001";Tomasz Kowalski;PL61109010140000071219812874;WBKPPLPP;350,00;EUR',
    'DE02120300000000202051;03.03.2026;03.03.2026;LASTSCHRIFT;"Strom Abschlag";Stadtwerke Bremen;DE12500105170648489890;BREXDEFF;-189,50;EUR',
  ].join("\r\n");

  await test("CSV der Sparkasse", () => {
    const result = parseCsv(sparkasse);
    assert.equal(result.transactions.length, 2);
    assert.equal(result.transactions[0].amountCents, 35000);
    assert.equal(result.transactions[0].counterpartyName, "Tomasz Kowalski");
    assert.equal(result.transactions[0].purpose, "Miete Maerz WW-2026-0001");
    assert.equal(result.transactions[1].amountCents, -18950);
    assert.equal(result.transactions[0].bookingDate.toISOString().slice(0, 10), "2026-03-01");
  });

  await test("CSV mit Komma als Trennzeichen und Soll/Haben-Spalte", () => {
    const csv = [
      "Datum,Betrag,Soll/Haben,Name,Verwendungszweck",
      "05.03.2026,350.00,H,Andrei Popescu,Miete",
      "06.03.2026,50.00,S,Reinigung Meier,Endreinigung",
    ].join("\n");
    const result = parseCsv(csv);
    assert.equal(result.transactions.length, 2);
    assert.equal(result.transactions[0].amountCents, 35000);
    assert.equal(result.transactions[1].amountCents, -5000);
  });

  await test("CSV mit Metazeilen vor der Kopfzeile", () => {
    const csv = [
      "Umsatzanzeige",
      "Konto;DE02120300000000202051",
      "",
      "Buchungstag;Verwendungszweck;Betrag",
      "01.03.2026;Miete;350,00",
      "Anfangssaldo;;1000,00",
    ].join("\n");
    const result = parseCsv(csv);
    assert.equal(result.transactions.length, 1);
    assert.equal(result.transactions[0].amountCents, 35000);
  });

  await test("CSV ohne erkennbare Kopfzeile schlägt verständlich fehl", () => {
    assert.throws(() => parseCsv("nur;irgendwelche;woerter\nohne;zahlen;hier"), /Kopfzeile/);
  });

  await test("Windows-1252 wird erkannt", () => {
    const latin1 = Buffer.from("Buchungstag;Verwendungszweck;Betrag\n01.03.2026;Grün;350,00", "latin1");
    const text = decodeBuffer(latin1);
    assert.ok(text.includes("Grün"), "Umlaut sollte korrekt dekodiert sein");
  });

  await test("MT940", () => {
    const mt940 = [
      ":20:STARTUMS",
      ":25:DE02120300000000202051",
      ":28C:00001/001",
      ":60F:C260301EUR1000,00",
      ":61:2603010301C350,00NTRFNONREF",
      ":86:166?00GUTSCHRIFT?20Miete Maerz WW-2026-?210001?32KOWALSKI TOMASZ",
      ":61:2603030303D189,50NDDTNONREF",
      ":86:005?00LASTSCHRIFT?20Strom Abschlag?32STADTWERKE BREMEN",
      ":62F:C260331EUR1160,50",
      "-",
    ].join("\n");

    const result = parseMt940(mt940);
    assert.equal(result.transactions.length, 2);
    assert.equal(result.iban, "DE02120300000000202051");
    assert.equal(result.transactions[0].amountCents, 35000);
    assert.equal(result.transactions[0].counterpartyName, "KOWALSKI TOMASZ");
    assert.equal(result.transactions[0].purpose, "Miete Maerz WW-2026-0001");
    assert.equal(result.transactions[1].amountCents, -18950);
    assert.equal(result.closingBalanceCents, 116050);
  });

  const camt = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <Stmt>
      <Acct><Id><IBAN>DE02120300000000202051</IBAN></Id></Acct>
      <Bal>
        <Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">1160.50</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
      </Bal>
      <Ntry>
        <Amt Ccy="EUR">350.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-03-01</Dt></BookgDt>
        <ValDt><Dt>2026-03-01</Dt></ValDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>WW-2026-0001</EndToEndId></Refs>
          <RltdPties>
            <Dbtr><Nm>Tomasz Kowalski</Nm></Dbtr>
            <DbtrAcct><Id><IBAN>PL61109010140000071219812874</IBAN></Id></DbtrAcct>
          </RltdPties>
          <RmtInf><Ustrd>Miete Maerz WW-2026-0001</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">189.50</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><Dt>2026-03-03</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <RltdPties><Cdtr><Nm>Stadtwerke Bremen</Nm></Cdtr></RltdPties>
          <RmtInf><Ustrd>Strom Abschlag</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

  await test("CAMT.053", async () => {
    const result = await parseCamt053(camt);
    assert.equal(result.transactions.length, 2);
    assert.equal(result.iban, "DE02120300000000202051");
    assert.equal(result.transactions[0].amountCents, 35000);
    assert.equal(result.transactions[0].counterpartyName, "Tomasz Kowalski");
    assert.equal(result.transactions[0].endToEndId, "WW-2026-0001");
    assert.equal(result.transactions[1].amountCents, -18950);
    assert.equal(result.closingBalanceCents, 116050);
  });

  await test("Format wird automatisch erkannt", async () => {
    assert.equal((await parseStatement("auszug.csv", Buffer.from(sparkasse))).format, "csv");
    assert.equal((await parseStatement("auszug.xml", Buffer.from(camt))).format, "camt053");
  });

  await test("Deduplizierung erkennt dieselbe Buchung wieder", async () => {
    const a = await parseStatement("auszug.csv", Buffer.from(sparkasse));
    const b = await parseStatement("auszug-2.csv", Buffer.from(sparkasse));
    assert.equal(
      dedupeHash("DE02120300000000202051", a.transactions[0]),
      dedupeHash("DE02120300000000202051", b.transactions[0]),
    );
    assert.notEqual(
      dedupeHash("DE02120300000000202051", a.transactions[0]),
      dedupeHash("DE02120300000000202051", a.transactions[1]),
    );
  });

  console.log("\nPDF-Kontoauszüge");

  const pdfText = [
    "VR Bank Nürnberg",
    "Kontoauszug Nr. 7/2026",
    "IBAN: DE19 7606 9559 0002 6789 00",
    "Kontostand am 30.06.2026, Auszug Nr. 6                          3.512,44 H",
    "01.07. 01.07. Überweisungsgutschr.                                470,00 H",
    " Tomasz Kowalski",
    " WW-IMP-0030 Miete Juli",
    "03.07. 03.07. Lastschrift                                         180,00 S",
    " N-ERGIE Abschlag Strom",
    "15.07. 15.07. Überweisungsgutschr.                                470,00 H",
    " Gzim Aliti Miete Juli WW-IMP-0038",
    "Kontostand am 31.07.2026                                        4.272,44 H",
    "Blatt 1 von 1",
  ].join("\n");

  await test("PDF-Text: Buchungen, Vorzeichen und IBAN", () => {
    const r = parsePdfText(pdfText);
    assert.equal(r.format, "pdf");
    assert.equal(r.iban, "DE19760695590002678900");
    assert.equal(r.transactions.length, 3, "Saldozeilen zählen nicht als Buchung");
    assert.equal(r.transactions[0].amountCents, 47000);
    assert.equal(r.transactions[1].amountCents, -18000);
    assert.ok(r.transactions[1].purpose?.includes("N-ERGIE"));
    assert.equal(r.transactions[0].bookingDate.toISOString().slice(0, 10), "2026-07-01");
  });

  await test("PDF-Text: Jahreszahl aus dem Kopf, Warnung bei fehlendem Kennzeichen", () => {
    const r = parsePdfText("Auszug 2025\n05.03. Gutschrift Miete 470,00\n");
    assert.equal(r.transactions[0].bookingDate.getUTCFullYear(), 2025);
    assert.ok(r.warnings.some((w) => w.includes("Soll/Haben")));
  });

  await test("PDF-Text ohne Buchungen schlägt verständlich fehl", () => {
    assert.throws(() => parsePdfText("Nur ein Anschreiben ohne Umsätze"), /keine Buchungszeilen/);
  });

  await test("Echte PDF-Datei wird erkannt und gelesen", async () => {
    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const seite = doc.addPage([595, 842]);
    const schrift = await doc.embedFont(StandardFonts.Courier);
    let y = 800;
    for (const zeile of pdfText.split("\n")) {
      seite.drawText(zeile, { x: 40, y, size: 9, font: schrift });
      y -= 14;
    }
    const bytes = Buffer.from(await doc.save({ useObjectStreams: false }));
    const r = await parseStatement("Kontoauszug_2026-07.pdf", bytes);
    assert.equal(r.format, "pdf");
    assert.equal(r.transactions.length, 3);
    assert.equal(r.transactions[2].amountCents, 47000);
  });

  await test("PDF-Text: VR-Bank-Layout mit Retoure und Sammelüberweisung", () => {
    const vr = [
      "Kontokorrent",
      "EUR-Konto Kontonummer 1234567",
      "Kontoauszug Nr. 1/2026 Blatt 1 von 2",
      "IBAN: DE19 7606 9559 0001 2345 67 BIC: GENODEF1XXX",
      "Bu-Tag Wert Vorgang",
      "alter Kontostand vom 30.12.2025 2.000,00 H",
      "05.01. 05.01. Retoure PN:931 10.115,00 H",
      "Beispiel Holding GmbH",
      "Retoure SEPA Ueberweisung vom 02.01.2026 SVWZ: RETURN",
      "14.01. 14.01. Echtzeit-Gutschrift PN:931 470,00 H",
      "Max Muster",
      "Miete 01/26",
      "14.01. 14.01. Sepa-Überweisung PN:804 9.758,00 S",
      "SEPA Sammel-Ueberweisung mit 2 Ueberweisungen",
      "neuer Kontostand vom 30.01.2026 2.827,00 H",
    ].join("\n");
    const r = parsePdfText(vr);
    assert.equal(r.transactions.length, 3);
    const summe = r.transactions.reduce((a, t) => a + t.amountCents, 0);
    assert.equal(summe, 1011500 + 47000 - 975800);
    assert.equal(r.iban, "DE19760695590001234567");
  });

  await test("PDF-Text: Qonto-Layout mit Punkt-Dezimalen", () => {
    const qonto = [
      "Kontoauszüge",
      "Vom 01/05/2026 bis zum 31/05/2026",
      "IBAN: DE62100101234597563524",
      "Kontostand am 01/05 + 0.00 EUR",
      "Abrechnungstag Transaktionen Belastung Gutschrift",
      "29/05 Qonto SA - French entity + 500.00 EUR",
      "Qonto Aufladung",
      "29/05 Qonto - 7.25 EUR",
      "Abonnement / Zusatzgebühren",
      "29/05 Max Muster + 1000.00 EUR",
      "Privateinlage",
      "Kontostand am 31/05 + 1492.75 EUR",
    ].join("\n");
    const r = parsePdfText(qonto);
    assert.equal(r.transactions.length, 3);
    const summe = r.transactions.reduce((a, t) => a + t.amountCents, 0);
    assert.equal(summe, 50000 - 725 + 100000, "auch 1000.00 ohne Tausendertrenner");
    assert.equal(r.transactions[0].bookingDate.toISOString().slice(0, 10), "2026-05-29");
    assert.equal(r.iban, "DE62100101234597563524");
  });

  console.log("\nVordrucke der Objekte");

  const { inspectTemplate, autoMap, fillTemplate, parseFieldMap } = await import("../src/lib/pdf-template");
  const vorlage = readFileSync(join(__dirname, "dateien", "vorlage-sankt-michael.pdf"));

  await test("Formularfelder werden erkannt", async () => {
    const info = await inspectTemplate(vorlage);
    assert.equal(info.pageCount, 3);
    const namen = info.fields.map((f) => f.name).sort();
    assert.deepEqual(namen, [
      "Name", "Ort Datum", "PLZ Ort", "Startdatum der Miete", "Strasse Hausnr", "Vorname",
    ]);
  });

  await test("Ein Feld auf mehreren Seiten wird als eines gefuehrt", async () => {
    const info = await inspectTemplate(vorlage);
    const ortDatum = info.fields.find((f) => f.name === "Ort Datum");
    assert.deepEqual(ortDatum?.pages, [1, 2, 3]);
  });

  await test("Zuordnung wird richtig geraten", async () => {
    const info = await inspectTemplate(vorlage);
    const map = autoMap(info.fields.map((f) => f.name));
    assert.equal(map["Vorname"], "mieter.vorname");
    assert.equal(map["Name"], "mieter.nachname");
    assert.equal(map["Strasse Hausnr"], "mieter.strasse");
    assert.equal(map["PLZ Ort"], "mieter.plzOrt");
    assert.equal(map["Startdatum der Miete"], "mietbeginn");
    assert.equal(map["Ort Datum"], "ortDatum");
  });

  await test("Gefuellte Vorlage behaelt Seitenzahl und traegt die Werte", async () => {
    const info = await inspectTemplate(vorlage);
    const map = autoMap(info.fields.map((f) => f.name));
    const gefuellt = await fillTemplate(vorlage, map, {
      "mieter.vorname": "Tomasz",
      "mieter.nachname": "Kowalski",
      "mieter.strasse": "Noetherstraße 61",
      "mieter.plzOrt": "91058 Erlangen",
      mietbeginn: "01.09.2026",
      ortDatum: "Erlangen, 21.08.2026",
    });
    const danach = await inspectTemplate(gefuellt);
    assert.equal(danach.pageCount, 3, "Seitenzahl bleibt gleich");
    assert.equal(danach.fields.length, 0, "Felder sind festgeschrieben");
    assert.ok(gefuellt.byteLength > 1000, "PDF ist nicht leer");
  });

  await test("Unbekannte Felder brechen das Fuellen nicht ab", async () => {
    const gefuellt = await fillTemplate(
      vorlage,
      { "Gibt Es Nicht": "mieter.name", Vorname: "mieter.vorname" },
      { "mieter.vorname": "Ana", "mieter.name": "Ana Marin" },
    );
    assert.ok(gefuellt.byteLength > 1000);
  });

  await test("Beschaedigte Zuordnung faellt auf leer zurueck", () => {
    assert.deepEqual(parseFieldMap("kein json"), {});
    assert.deepEqual(parseFieldMap('{"A":"gibt.es.nicht"}'), {});
    assert.deepEqual(parseFieldMap('{"A":"mieter.vorname"}'), { A: "mieter.vorname" });
  });

  console.log("\nLesbarkeit der Farben");

  const css = readFileSync(join(__dirname, "..", "src", "app", "globals.css"), "utf8");
  const t = readTokens(css);
  const WEISS = "#ffffff";

  // Jedes Paar, das in der Oberflaeche wirklich vorkommt, mit der Schwelle,
  // die WCAG 2.1 AA dafuer verlangt: 4.5 fuer Text, 3.0 fuer Flaechen und
  // grosse Schrift.
  const PAARE: Array<[string, string, string, number]> = [
    ["Fließtext auf Weiß", t["ink-900"], WEISS, 4.5],
    ["Nebentext auf Weiß", t["ink-500"], WEISS, 4.5],
    ["Nebentext auf Seitenhintergrund", t["ink-500"], t["ink-100"], 4.5],
    ["Beschriftung auf Weiß", t["ink-700"], WEISS, 4.5],
    ["Verweis auf Weiß", t["brand-700"], WEISS, 4.5],
    // Weiß auf dem Marken-Orange ist eine bewusste Entscheidung der Marke und
    // bleibt unter den 4.5:1 für normalen Text. Geprüft wird deshalb gegen die
    // Schwelle für große Schrift - und dass es nicht weiter absackt.
    ["Primärknopf", WEISS, t["accent-500"], 3.0],
    ["Primärknopf beim Überfahren", WEISS, t["accent-600"], 4.0],
    ["Markenknopf", WEISS, t["brand-700"], 4.5],
    ["Badge Marke", t["brand-800"], t["brand-100"], 4.5],
    ["Badge Akzent", t["accent-700"], t["accent-50"], 4.5],
    ["Seitenleiste: Eintrag", t["brand-200"], t["brand-950"], 4.5],
    ["Seitenleiste: Gruppentitel", t["brand-400"], t["brand-950"], 4.5],
    ["Seitenleiste: aktives Symbol", t["accent-400"], t["brand-950"], 3.0],
    ["Trennlinie auf Weiß", t["ink-200"], WEISS, 1.0],
    ["Kennzahl gut", t["emerald-600"], WEISS, 4.5],
    ["Kennzahl kritisch", t["rose-600"], WEISS, 4.5],
    ["Kennzahl offen", t["amber-600"], WEISS, 4.5],
    ["Kennzahl neutral", t["sky-600"], WEISS, 4.5],
    ["Hinweis grün", t["emerald-800"], t["emerald-50"], 4.5],
    ["Hinweis rot", t["rose-800"], t["rose-50"], 4.5],
    ["Hinweis gelb", t["amber-900"], t["amber-50"], 4.5],
    ["Hinweis blau", t["sky-800"], t["sky-50"], 4.5],
  ];

  for (const [name, vorne, hinten, schwelle] of PAARE) {
    await test(`${name} (mindestens ${schwelle}:1)`, () => {
      assert.ok(vorne, `Token fehlt für "${name}"`);
      assert.ok(hinten, `Token fehlt für "${name}"`);
      const wert = contrastRatio(vorne, hinten);
      assert.ok(
        wert >= schwelle,
        `${vorne} auf ${hinten} erreicht nur ${wert.toFixed(2)}:1`,
      );
    });
  }

  // --- Vertragsablage: Namen zuordnen ------------------------------------
  // Der Vorschlag darf grosszügig sein, aber nie zwei Menschen verschmelzen.

  const MIETER = [
    { id: "a", firstName: "Jurgin", lastName: "Haradinaj" },
    { id: "b", firstName: "Drilon", lastName: "Bucolli" },
    { id: "c", firstName: "Albin", lastName: "Bucolli" },
    { id: "d", firstName: "Granit", lastName: "Dermaku" },
  ];

  await test("Name wird aus dem Dokumenttitel zurückgewonnen", () => {
    assert.equal(nameAusTitel("Mietvertrag Ardit Beka (Bestand)"), "Ardit Beka");
    assert.equal(nameAusTitel("Mietvertrag Csaba Varadi (nur SEPA-Mandat)"), "Csaba Varadi");
    assert.equal(nameAusTitel("Mietvertrag Melos Vitia"), "Melos Vitia");
  });

  await test("Schreibfehler im Nachnamen wird vorgeschlagen", () => {
    const treffer = besterTreffer("Jurgin Hajdinaj", MIETER);
    assert.equal(treffer?.tenantId, "a");
  });

  await test("Schreibfehler im Vornamen wird vorgeschlagen", () => {
    const treffer = besterTreffer("Jurgen Haradinaj", MIETER);
    assert.equal(treffer?.tenantId, "a");
  });

  await test("Gleicher Nachname, anderer Vorname wird nicht vorgeschlagen", () => {
    // Dian, Drilon und Albin Bucolli sind drei verschiedene Menschen.
    const treffer = besterTreffer("Dian Bucolli", MIETER);
    assert.equal(treffer, null, `fälschlich vorgeschlagen: ${treffer?.name}`);
  });

  await test("Fremder Name liefert keinen Vorschlag", () => {
    assert.equal(besterTreffer("Felix Csonka", MIETER), null);
  });

  await test("Namensähnlichkeit: gleich ist 1, verschieden ist klein", () => {
    assert.equal(namensAehnlichkeit("Ardit Beka", "Ardit Beka"), 1);
    assert.ok(namensAehnlichkeit("Ardit Beka", "Melos Vitia") < 0.2);
    // Groß-/Kleinschreibung und Sonderzeichen dürfen nichts ändern.
    assert.equal(namensAehnlichkeit("ARDIT  BEKA", "Ardit Beka"), 1);
  });

  await test("Markenfarben stammen unverändert aus den Logo-Dateien", () => {
    assert.equal(t["accent-500"].toLowerCase(), "#ee5627", "Orange der W-Marke");
    assert.equal(t["brand-200"].toLowerCase(), "#c9dddc", "Mint des Schriftzugs");
  });

  console.log("\nTickets");

  await test("Der Statusknopf führt einmal im Kreis und bleibt dann stehen", () => {
    assert.equal(naechsterStatus("OFFEN"), "IN_ARBEIT");
    assert.equal(naechsterStatus("IN_ARBEIT"), "ERLEDIGT");
    assert.equal(naechsterStatus("ERLEDIGT"), null);
  });

  await test("Offenes steht oben, Erledigtes unten", () => {
    const tag = (n: number) => new Date(Date.UTC(2026, 0, n));
    const liste = sortiereTickets([
      { id: "erledigt", status: "ERLEDIGT", prioritaet: "HOCH", createdAt: tag(9) },
      { id: "offen-alt", status: "OFFEN", prioritaet: "NORMAL", createdAt: tag(1) },
      { id: "offen-dringend", status: "OFFEN", prioritaet: "HOCH", createdAt: tag(2) },
      { id: "in-arbeit", status: "IN_ARBEIT", prioritaet: "HOCH", createdAt: tag(8) },
    ]);
    assert.deepEqual(
      liste.map((eintrag) => eintrag.id),
      ["offen-dringend", "offen-alt", "in-arbeit", "erledigt"],
    );
  });

  await test("Ein neues Ticket liegt null Tage, keine negative Zahl", () => {
    const jetzt = new Date(Date.UTC(2026, 8, 14, 12, 0, 0));
    assert.equal(liegtSeitTagen(jetzt, jetzt), 0);
    // Uhrzeit in der Zukunft (Zeitumstellung, ungenaue Uhr) bleibt 0.
    assert.equal(liegtSeitTagen(new Date(Date.UTC(2026, 8, 14, 18, 0, 0)), jetzt), 0);
    assert.equal(liegtSeitTagen(new Date(Date.UTC(2026, 8, 7, 12, 0, 0)), jetzt), 7);
  });

  await test("Support-Meldung nennt der IT Seite, Fenster und Browser", () => {
    assert.equal(
      kontextText({ seite: "/buchhaltung/belege", fenster: "390×844", browser: "Safari 18 · iPhone" }),
      "Seite: /buchhaltung/belege · Fenster: 390×844 · Browser: Safari 18 · iPhone",
    );
    // Was fehlt, faellt weg statt als leeres "Fenster: " dazustehen.
    assert.equal(kontextText({ seite: "/mieter" }), "Seite: /mieter");
    assert.equal(kontextText({ seite: "", fenster: null }), null);
    assert.equal(kontextText({}), null);
  });

  console.log("\nMonatsanteil");

  await test("Voller Monat, Einzugsmonat und Auszugsmonat werden tageweise berechnet", () => {
    const melos = { startDate: new Date("2026-06-17T00:00:00Z"), endDate: new Date("2026-09-24T00:00:00Z"), monthlyRentCents: 47000 };
    assert.equal(tagespauschale(47000), 1567);
    // Einzug 17.06.: 14 Tage x 15,67 = 219,38 (so steht es auch im Import)
    assert.deepEqual(
      [monatsanteil(melos, 2026, 6).amountCents, monatsanteil(melos, 2026, 6).billedDays],
      [21938, 14],
    );
    // Dazwischen der volle Monat
    const juli = monatsanteil(melos, 2026, 7);
    assert.equal(juli.amountCents, 47000);
    assert.equal(juli.partial, false);
    assert.equal(anteilNotiz(juli), null);
    // Auszug 24.09.: 24 Tage x 15,67 = 376,08
    const sept = monatsanteil(melos, 2026, 9);
    assert.equal(sept.amountCents, 37608);
    assert.equal(sept.billedDays, 24);
    assert.equal(anteilNotiz(sept), "Anteilig: 24 Tag(e) × 15,67 €");
    // Nie mehr als eine Monatsmiete, auch im 31-Tage-Monat mit Auszug am 31.
    const lang = { startDate: new Date("2026-01-02T00:00:00Z"), endDate: null, monthlyRentCents: 47000 };
    assert.equal(monatsanteil(lang, 2026, 1).amountCents, Math.min(47000, 30 * 1567));
    // Ein- und Auszug im selben Monat
    const kurz = { startDate: new Date("2026-03-10T00:00:00Z"), endDate: new Date("2026-03-12T00:00:00Z"), monthlyRentCents: 30000 };
    assert.equal(monatsanteil(kurz, 2026, 3).amountCents, 3 * 1000);
  });

  console.log("\nStockwerke");

  await test("Stockwerke sortieren sich wie im Haus: Keller, EG, 1. OG, 2. OG, DG, Unbekanntes, Leeres", () => {
    assert.deepEqual(
      sortiereStockwerke(["DG", "Erdgeschoss", "2. OG", "KG", "1 OG", "Anbau", ""]),
      ["KG", "Erdgeschoss", "1 OG", "2. OG", "DG", "Anbau", ""],
    );
    assert.equal(stockwerkRang("Obergeschoss"), 1);
    assert.equal(stockwerkRang("3. Stock links"), 3);
    assert.equal(stockwerkRang("Dachgeschoss"), 100);
    assert.equal(stockwerkRang(null), 1000);
  });

  console.log("\nZahlungserinnerung");

  await test("Erinnerung nennt Monat, offenen Betrag, den 15. und die Bankverbindung", () => {
    const text = mahnungAlbanisch({
      vorname: "Arben",
      jahr: 2026,
      monat: 9,
      offenCents: 47000,
      kontoinhaber: "Wohnwerk Immobilien eGbR",
      iban: "DE62100110012345678924",
      bank: "Qonto",
    });
    assert.ok(text.startsWith("Përshëndetje Arben,"));
    assert.ok(text.includes("shtator 2026"), "albanischer Monatsname");
    assert.ok(text.includes("470,00"), "offener Betrag mit Komma");
    assert.ok(text.includes(`deri më ${ZAHLTAG} shtator`), "Frist dieses Monats");
    assert.ok(text.includes(`deri më ${ZAHLTAG} të çdo muaji`), "Regel: immer zum 15.");
    assert.ok(text.includes("IBAN: DE62 1001 1001 2345 6789 24"), "IBAN in Vierergruppen");
    assert.ok(text.includes("Banka: Qonto"));
    // Verwendungszweck deutsch und immer "Miete <Monat> <Jahr>" - er landet auf dem Kontoauszug.
    assert.ok(text.includes("Qëllimi i pagesës: Miete September 2026"), "Verwendungszweck");
    assert.equal(ZAHLTAG, 15);
  });

  await test("Ohne IBAN fehlt der Bankblock, statt mit leerer Zeile dazustehen", () => {
    const text = mahnungAlbanisch({
      vorname: "Arben",
      jahr: 2026,
      monat: 1,
      offenCents: 100,
      kontoinhaber: "Wohnwerk",
      iban: "  ",
    });
    assert.ok(!text.includes("IBAN"));
    assert.ok(!text.includes("Të dhënat e bankës"));
    assert.ok(text.includes("janar 2026"));
    assert.ok(text.includes("Qëllimi i pagesës: Miete Januar 2026"), "Zweck auch ohne IBAN");
    assert.equal(ibanLesbar(" DE62 1001 1001 2345 6789 24 "), "DE62 1001 1001 2345 6789 24");
  });

  await test("Gesamtrückstand listet jede Miete, die Kaution zuletzt, und die Summe", () => {
    const text = rueckstandAlbanisch({
      vorname: "Ensar",
      posten: [
        { art: "DEPOSIT", jahr: 2026, monat: 8, offenCents: 20000 },
        { art: "RENT", jahr: 2026, monat: 9, offenCents: 12000 },
        { art: "RENT", jahr: 2026, monat: 8, offenCents: 35000 },
        // Nichts mehr offen: taucht nicht auf
        { art: "RENT", jahr: 2026, monat: 7, offenCents: 0 },
      ],
      kontoinhaber: "Wohnwerk Immobilien eGbR",
      iban: "DE62100110012345678924",
      bank: "Qonto",
    });
    // Intl setzt vor dem Euro-Zeichen ein geschuetztes Leerzeichen - fuer den Vergleich egal.
    const zeilen = text.replace(/[\u00a0\u202f]/g, " ").split("\n");
    const listen = zeilen.filter((z) => z.startsWith("- "));
    assert.deepEqual(listen, [
      "- Qiraja për gusht 2026: 350,00 €",
      "- Qiraja për shtator 2026: 120,00 €",
      "- Depozita (kaucioni): 200,00 €",
    ]);
    assert.ok(zeilen.includes("Gjithsej për t'u paguar: 670,00 €"), "Summe");
    assert.ok(text.includes(`deri më ${ZAHLTAG} të çdo muaji`), "Regel: immer zum 15.");
    assert.ok(text.includes("IBAN: DE62 1001 1001 2345 6789 24"));
    assert.ok(text.includes("Qëllimi i pagesës: Miete August 2026, September 2026 + Kaution"), "Zweck gesamt");
    assert.ok(!text.includes("korrik"), "beglichener Juli fehlt");
  });

  await test("Verwendungszweck gesamt: nur Kaution, nur Miete, beides", () => {
    assert.equal(verwendungszweckGesamt([{ art: "DEPOSIT", jahr: 2026, monat: 8, offenCents: 1 }]), "Kaution");
    assert.equal(
      verwendungszweckGesamt([{ art: "RENT", jahr: 2026, monat: 9, offenCents: 1 }]),
      "Miete September 2026",
    );
    assert.equal(
      verwendungszweckGesamt([
        { art: "RENT", jahr: 2027, monat: 1, offenCents: 1 },
        { art: "RENT", jahr: 2026, monat: 12, offenCents: 1 },
        { art: "DEPOSIT", jahr: 2026, monat: 12, offenCents: 1 },
      ]),
      "Miete Dezember 2026, Januar 2027 + Kaution",
    );
  });

  await test("Erinnerung in fünf Sprachen: Monat, Betrag, Zahltag und deutscher Zweck überall", () => {
    const angaben = { vorname: "Arben", jahr: 2026, monat: 9, offenCents: 47000, kontoinhaber: "Wohnwerk", iban: "DE62100110012345678924" };
    const erwartet: Record<string, { monat: string; betrag: string; frist: string }> = {
      sq: { monat: "shtator 2026", betrag: "470,00 €", frist: "deri më 15 shtator" },
      bg: { monat: "септември 2026 г.", betrag: "470,00 €", frist: "до 15 септември" },
      ro: { monat: "septembrie 2026", betrag: "470,00 €", frist: "până la 15 septembrie" },
      hu: { monat: "2026. szeptember", betrag: "470,00 €", frist: "szeptember 15-éig" },
      en: { monat: "September 2026", betrag: "€470.00", frist: "by 15th September" },
    };
    assert.deepEqual([...MAHN_SPRACHEN], Object.keys(erwartet));
    for (const sprache of MAHN_SPRACHEN) {
      const text = mahnungText(sprache, angaben).replace(/[\u00a0\u202f]/g, " ");
      const e = erwartet[sprache];
      assert.ok(text.includes(e.monat), `${sprache}: Monat "${e.monat}"`);
      assert.ok(text.includes(e.betrag), `${sprache}: Betrag "${e.betrag}"`);
      assert.ok(text.includes(e.frist), `${sprache}: Frist "${e.frist}"`);
      assert.ok(text.includes("IBAN: DE62 1001 1001 2345 6789 24"), `${sprache}: IBAN`);
      // Der Zweck bleibt deutsch - er landet auf dem deutschen Kontoauszug.
      assert.ok(text.includes("Miete September 2026"), `${sprache}: Zweck`);
      assert.ok(text.trimEnd().endsWith("Wohnwerk"), `${sprache}: Absender`);
      // Der Hinweis auf den Vorschuss steht unten, nach dem Zweck und vor dem Dank.
      const zweckZeile = text.split("\n").findIndex((z) => z.includes("Miete September 2026"));
      const dankZeile = text.split("\n").length - 2;
      assert.ok(dankZeile - zweckZeile === 4, `${sprache}: Vorschuss-Hinweis zwischen Zweck und Dank`);
      assert.ok(!text.includes("undefined"), `${sprache}: kein undefined`);
    }
    assert.ok(istMahnSprache("bg"));
    assert.ok(!istMahnSprache("de"));
    assert.ok(!istMahnSprache(undefined));
  });

  await test("Gesamtaufstellung in fünf Sprachen: drei Posten, Summe, Kaution zuletzt", () => {
    const posten = [
      { art: "DEPOSIT" as const, jahr: 2026, monat: 8, offenCents: 20000 },
      { art: "RENT" as const, jahr: 2026, monat: 9, offenCents: 47000 },
      { art: "RENT" as const, jahr: 2026, monat: 8, offenCents: 35000 },
    ];
    const summe: Record<string, string> = { sq: "1020,00 €", bg: "1020,00 €", ro: "1.020,00 €", hu: "1020,00 €", en: "€1,020.00" };
    for (const sprache of MAHN_SPRACHEN) {
      const text = rueckstandText(sprache, { vorname: "Arben", posten, kontoinhaber: "Wohnwerk", iban: "" }).replace(/[\u00a0\u202f]/g, " ");
      const listen = text.split("\n").filter((z) => z.startsWith("- "));
      assert.equal(listen.length, 3, `${sprache}: drei Posten`);
      assert.ok(listen[2].includes("200,00 €") || listen[2].includes("€200.00"), `${sprache}: Kaution zuletzt`);
      assert.ok(text.includes(summe[sprache]), `${sprache}: Summe ${summe[sprache]}`);
      assert.ok(text.includes("Miete August 2026, September 2026 + Kaution"), `${sprache}: Zweck`);
      assert.ok(!text.includes("IBAN"), `${sprache}: ohne IBAN kein Bankblock`);
    }
  });

  await test("Letzte Mahnung: Frist eine Woche, Hinweis auf den Anwalt, kein Vorschuss", () => {
    const frist = fristInEinerWoche(new Date(Date.UTC(2026, 9, 28, 15)));
    assert.equal(frist.toISOString().slice(0, 10), "2026-11-04");
    const posten = [{ art: "RENT" as const, jahr: 2026, monat: 10, offenCents: 47000 }];
    const datum: Record<string, string> = { sq: "04.11.2026", bg: "04.11.2026 г.", ro: "04.11.2026", hu: "2026. 11. 04.", en: "04/11/2026" };
    const anwalt: Record<string, string> = { sq: "avokat", bg: "адвокат", ro: "avocat", hu: "ügyvéd", en: "lawyer" };
    for (const sprache of MAHN_SPRACHEN) {
      const normal = rueckstandText(sprache, { vorname: "Arben", posten, kontoinhaber: "Wohnwerk", iban: "DE00" });
      const text = rueckstandText(sprache, { vorname: "Arben", posten, kontoinhaber: "Wohnwerk", iban: "DE00", stufe: "anwalt", frist });
      assert.ok(text.includes(datum[sprache]), `${sprache}: Frist ${datum[sprache]}`);
      assert.ok(text.includes(anwalt[sprache]), `${sprache}: Anwalt`);
      assert.ok(!normal.includes(anwalt[sprache]), `${sprache}: Erinnerung ohne Anwalt`);
      assert.ok(text.includes("Miete Oktober 2026"), `${sprache}: Zweck`);
      assert.ok(text.trimEnd().endsWith("Wohnwerk"), `${sprache}: Absender`);
      assert.ok(!text.includes("undefined"), `${sprache}: kein undefined`);
    }
  });

  await test("WhatsApp-Nummer: Vorwahl erkannt, deutsche Null ergänzt, Kosovo bleibt Kosovo", () => {
    assert.equal(whatsappNummer("+49 151 234 5678"), "491512345678");
    assert.equal(whatsappNummer("0049 151 2345678"), "491512345678");
    assert.equal(whatsappNummer("0151 2345678"), "491512345678");
    assert.equal(whatsappNummer("0151/2345678"), "491512345678");
    assert.equal(whatsappNummer("+383 44 123 456"), "38344123456");
    assert.equal(whatsappNummer("+355 69 123 4567"), "355691234567");
    // Leer oder zu kurz: kein Link, statt eines Links ins Leere.
    assert.equal(whatsappNummer(""), null);
    assert.equal(whatsappNummer(null), null);
    assert.equal(whatsappNummer("12345"), null);
  });

  await test("WhatsApp-Link trägt den Text vorbelegt und ist ohne Nummer null", () => {
    const link = whatsappLink("+49 151 2345678", "Përshëndetje Arben,\nqiraja për shtator");
    assert.ok(link?.startsWith("https://wa.me/491512345678?text="));
    assert.ok(link?.includes(encodeURIComponent("Përshëndetje Arben,\nqiraja për shtator")));
    assert.equal(whatsappLink(null, "x"), null);
  });

  await test("Kautionsabrechnung: Abzüge, offene Miete und Rückzahlung", () => {
    const angaben = {
      vorname: "Arben",
      kautionCents: 20000,
      abzuege: [
        { grund: "SCHADEN" as const, text: "Tür Zimmer 2", cents: 5000 },
        { grund: "SCHLUESSEL" as const, text: "", cents: 3000 },
      ],
      offeneMieten: [{ jahr: 2026, monat: 10, offenCents: 4000 }],
      kontoinhaber: "Wohnwerk GbR",
      iban: "DE62100101234597563524",
    };
    assert.deepEqual(kautionsSaldo(angaben), { abzugCents: 12000, restCents: 8000 });
    const de = kautionText("de", angaben).replace(/[\u00a0\u202f]/g, " ");
    assert.ok(de.includes("Gezahlte Kaution: 200,00 €"), de);
    assert.ok(de.includes("- Schaden (Tür Zimmer 2): −50,00 €"), de);
    assert.ok(de.includes("- Schlüssel nicht zurückgegeben: −30,00 €"), de);
    assert.ok(de.includes("- Offene Miete Oktober 2026: −40,00 €"), de);
    assert.ok(de.includes("Du bekommst von der Kaution zurück: 80,00 €"), de);
    // Rueckzahlung: keine Bankverbindung der Hausverwaltung, stattdessen Bitte um IBAN.
    assert.ok(!de.includes("DE62"), de);
    const sq = kautionText("sq", angaben).replace(/[\u00a0\u202f]/g, " ");
    assert.ok(sq.startsWith("Përshëndetje Arben,"), sq);
    assert.ok(sq.includes("Dëm (Tür Zimmer 2)"), sq);
    assert.ok(sq.includes("tetor 2026"), sq);
    for (const sprache of KAUTION_SPRACHEN) assert.ok(kautionText(sprache, angaben).endsWith("Wohnwerk"));
  });

  await test("Kautionsabrechnung: Abzüge über der Kaution ergeben Nachzahlung mit Bankverbindung", () => {
    const text = kautionText("en", {
      vorname: "Ion",
      kautionCents: 0,
      abzuege: [{ grund: "REINIGUNG", text: "", cents: 6000 }],
      offeneMieten: [],
      kontoinhaber: "Wohnwerk GbR",
      iban: "DE62100101234597563524",
    }).replace(/[\u00a0\u202f]/g, " ");
    assert.ok(text.includes("- Cleaning: −€60.00"), text);
    assert.ok(text.includes("Amount you still have to pay: €60.00"), text);
    assert.ok(text.includes("IBAN: DE62 1001 0123 4597 5635 24"), text);
    assert.ok(text.includes("Account holder: Wohnwerk GbR"), text);
  });

  await test("Qonto: Gutschrift wird zur Buchung mit Berliner Datum und Kennung", () => {
    const b = qontoZuBuchung({
      id: "7f1c-uuid",
      amount_cents: 47000,
      side: "credit",
      status: "completed",
      currency: "EUR",
      label: "VALON SEJDIU",
      clean_counterparty_name: "Valon Sejdiu",
      reference: "Miete Oktober WW-2026-0009",
      operation_type: "income",
      settled_at: "2026-09-30T22:30:00.000Z", // 1. Oktober, 00:30 Uhr in Berlin
      emitted_at: "2026-09-30T22:29:00.000Z",
      income: { counterparty_account_number: "DE89 3704 0044 0532 0130 00" },
    });
    assert.ok(b);
    assert.equal(b.bookingDate.toISOString(), "2026-10-01T00:00:00.000Z");
    assert.equal(b.amountCents, 47000);
    assert.equal(b.counterpartyName, "Valon Sejdiu");
    assert.equal(b.counterpartyIban, "DE89370400440532013000");
    assert.equal(b.purpose, "Miete Oktober WW-2026-0009");
    assert.equal(b.endToEndId, "qonto:7f1c-uuid");
  });

  await test("Qonto: Lastschrift negativ, ausstehende und 0-€-Umsätze werden übersprungen", () => {
    const ab = qontoZuBuchung({ id: "a", amount: "75.00", side: "debit", status: "completed", label: "ESTW", settled_at: "2026-10-02T08:00:00Z" });
    assert.equal(ab?.amountCents, -7500);
    assert.equal(qontoZuBuchung({ id: "b", amount_cents: 100, side: "credit", status: "pending", settled_at: "2026-10-02T08:00:00Z" }), null);
    assert.equal(qontoZuBuchung({ id: "c", amount_cents: 0, side: "credit", status: "completed", settled_at: "2026-10-02T08:00:00Z" }), null);
    assert.equal(berlinTag("2026-01-15T23:30:00Z").toISOString(), "2026-01-16T00:00:00.000Z");
  });

  await test("Qonto: gleiche Zahlung aus Auszug und API wird erkannt, andere nicht", () => {
    const tag = (d: string) => new Date(`${d}T00:00:00Z`);
    const auszug = { bookingDate: tag("2026-09-29"), amountCents: 57608, counterpartyName: "Romeo Hoxha" };
    assert.ok(gleicheZahlung(auszug, { bookingDate: tag("2026-09-30"), amountCents: 57608, counterpartyName: "ROMEO HOXHA" }));
    assert.ok(gleicheZahlung(auszug, { bookingDate: tag("2026-09-29"), amountCents: 57608, counterpartyName: "Romeo Hoxha Überweisung" }));
    assert.ok(!gleicheZahlung(auszug, { bookingDate: tag("2026-09-29"), amountCents: 57600, counterpartyName: "Romeo Hoxha" }));
    assert.ok(!gleicheZahlung(auszug, { bookingDate: tag("2026-10-05"), amountCents: 57608, counterpartyName: "Romeo Hoxha" }));
    assert.ok(!gleicheZahlung(auszug, { bookingDate: tag("2026-09-29"), amountCents: 57608, counterpartyName: "Ensar Bedjeti" }));
  });

  await test("Qonto-Beleg: Dateiname mit Datum, Gegenpartei und Endung", () => {
    const tag = new Date("2026-10-04T00:00:00Z");
    assert.equal(belegDateiname(tag, "ESTW Erlanger Stadtwerke", "Rechnung Oktober.PDF"), "2026-10-04 ESTW Erlanger Stadtwerke.pdf");
    assert.equal(belegDateiname(tag, null, "scan.jpg"), "2026-10-04 scan.jpg");
    assert.equal(belegDateiname(tag, "A/B: GmbH", null), "2026-10-04 A B GmbH.pdf");
  });

  await test("Zuordnung: Monate aus dem Verwendungszweck, Bankstempel zählen nicht", () => {
    const bezug = new Date("2026-10-15T00:00:00Z");
    const m = (t: string) => monateAusText(t, bezug).map((x) => `${x.jahr}-${x.monat}`).join(",");
    assert.equal(m("Valon Sejdiu Miete September"), "2026-9");
    assert.equal(m("Miete September 2026, Oktober 2026+Kaution"), "2026-9,2026-10");
    assert.equal(m("Semptember 2026+ kaution"), "2026-9");
    assert.equal(m("Miete 10/26"), "2026-10");
    assert.equal(m("miete 09/2026"), "2026-9");
    assert.equal(m("Qiraja per muajin Tetor, Sankt michael 27"), "2026-10");
    assert.equal(m("Miete Octomber - Granit Bajraktari"), "2026-10");
    assert.equal(m("Miete , Gerian Bardhi, Sankt Michael 27, ErlangenDATUM 14.08.2026, 14."), "");
    assert.equal(m("Miete 15/10"), "");
    assert.equal(m("Xhoni Bilushi 30/06/26 Rent Hous"), "");
    assert.equal(m("Miete Maier"), "");
    // Januar-Zahlung fuer Dezember: Vorjahr
    assert.equal(monateAusText("Miete Dezember", new Date("2027-01-05T00:00:00Z")).map((x) => x.jahr).join(), "2026");
    assert.ok(nenntKaution("Lavdim Kerolli Kaucion"));
    assert.ok(!nenntKaution("Miete Oktober"));
  });

  await test("Zuordnung: abgehakter September bekommt die September-Zahlung, nicht der Oktober", () => {
    const f = (id: string, monat: number, status: string, manuell = false): ZuordnungsForderung => ({
      id, kind: "RENT", jahr: 2026, monat, dueDate: new Date(Date.UTC(2026, monat - 1, 1)), amountCents: 47000, zugeordnetCents: 0, status, manuell,
    });
    const forderungen = [f("sep", 9, "PAID", true), f("okt", 10, "OPEN")];
    // Mit Monatsangabe
    assert.deepEqual(zuordnungPlanen({ bookingDate: new Date("2026-09-23T00:00:00Z"), freiCents: 47000, text: "Miete September" }, forderungen), [{ forderungId: "sep", cents: 47000 }]);
    // Ohne Monatsangabe, Zahlung im September: auch September
    assert.deepEqual(zuordnungPlanen({ bookingDate: new Date("2026-09-23T00:00:00Z"), freiCents: 47000, text: "Miete" }, forderungen), [{ forderungId: "sep", cents: 47000 }]);
    // Zahlung im Oktober, September schon mit Geld belegt: Oktober
    const septBelegt = [{ ...forderungen[0], zugeordnetCents: 47000 }, forderungen[1]];
    assert.deepEqual(zuordnungPlanen({ bookingDate: new Date("2026-10-15T00:00:00Z"), freiCents: 47000, text: "Miete" }, septBelegt), [{ forderungId: "okt", cents: 47000 }]);
  });

  await test("Zuordnung: späte Zahlung wird gegen den ältesten Posten gerechnet (Drilon Xhemaili)", () => {
    // Einzug 14.09., September anteilig 266,39 von Hand abgehakt, Kaution 200 offen,
    // Oktober 470 offen. Am 01.10. kommen 466,39 "Kaution und Miete".
    const forderungen: ZuordnungsForderung[] = [
      { id: "kau", kind: "DEPOSIT", jahr: 2026, monat: 9, dueDate: new Date("2026-09-14T00:00:00Z"), amountCents: 20000, zugeordnetCents: 0, status: "OPEN", manuell: false },
      { id: "sep", kind: "RENT", jahr: 2026, monat: 9, dueDate: new Date("2026-09-01T00:00:00Z"), amountCents: 26639, zugeordnetCents: 0, status: "PAID", manuell: true },
      { id: "okt", kind: "RENT", jahr: 2026, monat: 10, dueDate: new Date("2026-10-01T00:00:00Z"), amountCents: 47000, zugeordnetCents: 0, status: "OPEN", manuell: false },
    ];
    assert.deepEqual(
      zuordnungPlanen({ bookingDate: new Date("2026-10-01T00:00:00Z"), freiCents: 46639, text: "Drilon Xhemaili Kaution und Miete" }, forderungen),
      [{ forderungId: "kau", cents: 20000 }, { forderungId: "sep", cents: 26639 }],
    );
  });

  await test("Zuordnung: nie weit in die Zukunft, Kaution vor Miete, Rückstand zuerst", () => {
    const f = (id: string, kind: string, monat: number, status = "OPEN", betrag = 47000): ZuordnungsForderung => ({
      id, kind, jahr: 2026, monat, dueDate: new Date(Date.UTC(2026, monat - 1, kind === "DEPOSIT" ? 20 : 1)), amountCents: betrag, zugeordnetCents: 0, status, manuell: false,
    });
    // August-Zahlung, August und September schon bezahlt (nicht von Hand): Oktober ist zu weit weg.
    assert.deepEqual(
      zuordnungPlanen({ bookingDate: new Date("2026-08-07T00:00:00Z"), freiCents: 47000, text: "Miete" }, [f("aug", "RENT", 8, "PAID"), f("okt", "RENT", 10)]),
      [],
    );
    // Kaution genannt: zuerst die Kaution, Rest an die faellige Miete.
    assert.deepEqual(
      zuordnungPlanen({ bookingDate: new Date("2026-09-25T00:00:00Z"), freiCents: 67000, text: "Miete + Kaution" }, [f("kau", "DEPOSIT", 9, "OPEN", 20000), f("sep", "RENT", 9)]),
      [{ forderungId: "kau", cents: 20000 }, { forderungId: "sep", cents: 47000 }],
    );
    // Rueckstand: aelteste offene Miete zuerst.
    assert.deepEqual(
      zuordnungPlanen({ bookingDate: new Date("2026-10-15T00:00:00Z"), freiCents: 47000, text: "Miete" }, [f("okt", "RENT", 10), f("sep", "RENT", 9)]),
      [{ forderungId: "sep", cents: 47000 }],
    );
    // Vorauszahlung wenige Tage vor Faelligkeit ist erlaubt.
    assert.deepEqual(
      zuordnungPlanen({ bookingDate: new Date("2026-09-28T00:00:00Z"), freiCents: 47000, text: "Miete" }, [f("sep", "RENT", 9, "PAID"), f("okt", "RENT", 10)]),
      [{ forderungId: "okt", cents: 47000 }],
    );
  });

  await test("Zuordnung: Namen mit kleinen Schreibabweichungen werden erkannt, andere nicht", () => {
    assert.equal(namensAbstand("allija", "alliaj"), 1);
    const passt = (text: string, firstName: string, lastName: string) => mieterPasst(text, { firstName, lastName });
    assert.ok(passt("Jurgin Hajdinaj Miete October (Jurgin Hajdinaj ) SANKT MICHAEL 27", "Jurgin", "Haradinaj"));
    assert.ok(passt("Doris Alliaj Semptember 2026+ kaution", "Doris", "Allija"));
    assert.ok(passt("Gezim Nikqi Qiraja", "Gzim", "Nikqi"));
    assert.ok(!passt("Gezim Nikqi Qiraja", "Liridon", "Nikqi"));
    assert.ok(passt("Argjent Xhejkaj", "Argjent", "Xhekaj"));
    assert.ok(passt("Xhoni Bilushi Rent", "Xhoni", "Belushi"));
    assert.ok(passt("Ensar Bedjeti Miete", "Ensar", "Bexheti"));
    assert.ok(passt("Miete, Florian Gjata , sankt michael 27", "Florijan", "Gjata"));
    // Verwandte mit gleichem Nachnamen bleiben getrennt.
    assert.ok(!passt("Elvir Memedi Miete 10/26", "Ardijan", "Memedi"));
    assert.ok(!passt("Alban Bajraktari Miete", "Granit", "Bajraktari"));
    // Ganz andere Namen nicht.
    assert.ok(!passt("Juljan Hoxhaj Miete", "Romeo", "Hoxha"));
    assert.ok(!passt("Valon Dobratiqi Miete", "Valon", "Sejdiu"));
  });

  await test("Kautionsabrechnung: Guthaben aus zu viel gezahlter Miete kommt mit zurück", () => {
    const a = { vorname: "Ardit", kautionCents: 20000, abzuege: [], offeneMieten: [], guthabenCents: 4700, kontoinhaber: "Wohnwerk GbR", iban: "" };
    assert.deepEqual(kautionsSaldo(a), { abzugCents: 0, restCents: 24700 });
    const de = kautionText("de", a).replace(/[\u00a0\u202f]/g, " ");
    assert.ok(de.includes("Zu viel gezahlte Miete: +47,00 €"), de);
    assert.ok(de.includes("Du bekommst von der Kaution zurück: 247,00 €"), de);
  });

  await test("Zuordnung: Guthaben tilgt den nächsten fälligen Monat (Leon Dobra)", () => {
    // 470 gezahlt am 14.09., 370 davon fuer September; Auszug 05.10., Oktober 61,65 offen.
    const okt: ZuordnungsForderung = { id: "okt", kind: "RENT", jahr: 2026, monat: 10, dueDate: new Date("2026-10-01T00:00:00Z"), amountCents: 6165, zugeordnetCents: 0, status: "OPEN", manuell: false };
    const zahlung = { bookingDate: new Date("2026-09-14T00:00:00Z"), freiCents: 10000, text: "Leon Dobra Überweisung" };
    assert.deepEqual(zuordnungPlanen(zahlung, [okt]), []);
    assert.deepEqual(zuordnungPlanen({ ...zahlung, guthaben: true }, [okt]), [{ forderungId: "okt", cents: 6165 }]);
  });

  await test("Zuordnung: Guthaben belegt eine abgehakte Kaution ohne Geld (Ramadan Mekshi)", () => {
    const kaution: ZuordnungsForderung = { id: "kau", kind: "DEPOSIT", jahr: 2026, monat: 4, dueDate: new Date("2026-04-10T00:00:00Z"), amountCents: 20000, zugeordnetCents: 0, status: "PAID", manuell: true };
    const zahlung = { bookingDate: new Date("2026-06-15T00:00:00Z"), freiCents: 20000, text: "Ramadan Mekshi Miete" };
    assert.deepEqual(zuordnungPlanen(zahlung, [kaution]), []);
    assert.deepEqual(zuordnungPlanen({ ...zahlung, guthaben: true }, [kaution]), [{ forderungId: "kau", cents: 20000 }]);
  });

  await test("Eigenbeleg Objektmiete: Mietzahlung wird dem Objekt über die Adresse zugeordnet", () => {
    const objekte = [
      { id: "nbg", name: "Nürnberger Str. Bamberg", street: "Nürnbergerstr. 149", ownerName: "Christian Kalb" },
      { id: "dechs", name: "Dechsendorfer Str. 5 Erlangen", street: "Dechsendorfer Str. 5", ownerName: "Christian Kalb" },
      { id: "stm", name: "Sankt Michael 27", street: "Sankt Michael 27", ownerName: null },
    ];
    const zahlung = (purpose: string, counterpartyName = "X") => objektZurMietzahlung({ direction: "DEBIT", purpose, counterpartyName }, objekte)?.id ?? null;
    assert.equal(adressSchluessel("Nürnbergerstr. 149"), adressSchluessel("Nuernberger Str. 149"));
    assert.equal(zahlung("Verwendungszweck: Miete 09/2026 Nuernberger Str. 149 Bamberg (anteilig"), "nbg");
    assert.equal(zahlung("Verwendungszweck: Miete 10/2026 Dechsendorfer Str. 5 Hinterhaus 1. OG", "ERDECHS GmbH"), "dechs");
    assert.equal(zahlung("Sepa-Überweisung PN:801 Alexander Rizzelli Miete mfh St Michael 27 Sec"), "stm");
    assert.equal(zahlung("Rechnung 2026-051"), null);
    // "Mietzahlung" statt "Miete"
    assert.equal(zahlung("Echtzeit-Überweisung PN:801 Alexander Rizzelli Mietzahlung 02/2026 mfh st Michael 27 Erlangen"), "stm");
    // Kaution an den Vermieter: kein Eigenbeleg
    assert.equal(zahlung("Alexander Rizzelli Kaution St. Michael 27 Erlangen"), null);
    // Bekannter Vermieter, nur Adresse im Zweck
    const mitBamberg = [...objekte, { id: "bam", name: "Bamberg, Dr. Martinet Str. 3", street: "Dr.-Martinet-Straße 3", ownerName: null }];
    assert.equal(objektZurMietzahlung({ direction: "DEBIT", purpose: "Christian Kalb Dr. Martinet Str. 3, Gaustadt, EG links.", counterpartyName: "Christian Kalb" }, mitBamberg)?.id, "bam");
    assert.equal(objektZurMietzahlung({ direction: "DEBIT", purpose: "Dr. Martinet Str. 3 Reparatur", counterpartyName: "Handwerker GmbH" }, mitBamberg), null);
    assert.equal(objektZurMietzahlung({ direction: "CREDIT", purpose: "Miete Sankt Michael 27", counterpartyName: "Mieter" }, objekte), null);
  });

  await test("Eigenbeleg: Kautionsrückzahlungen werden erkannt, Kaution an Vermieter nicht", () => {
    const d = (purpose: string) => istKautionsRueckzahlung({ direction: "DEBIT", purpose });
    assert.ok(d("Rueckzahlung Kaution"));
    assert.ok(d("Ardi Syla Kaution Rueckzahlung"));
    assert.ok(d("Manuel Shuli Rückzahlung Kaution"));
    assert.ok(!d("Alexander Rizzelli Kaution St. Michael 27 Erlangen"));
    assert.ok(!istKautionsRueckzahlung({ direction: "CREDIT", purpose: "Rueckzahlung Kaution" }));
  });

  await test("Eigenbeleg: VR-Bank-Kontoabschluss erkennen und Posten lesen", () => {
    const zweck = "Abschluss PN:905 11,98400% * Sollzins 3101 0,00H 0,30 * Überweisung Online 2 3101 0,60S 0,50 * Einlösung Lastschri 3 3101 1,50S 0,50 * Gutschrift Überweis 29 3101 14,50S 0,50 * Sonstige Buchungen 1 3101 0,50S * Kontoführungsentgelt 3101 6,90S Abschluss vom 30.12.2025 bis 31.01.2026 für Konto 2678900 Rechnung Nr. 0002678900.20260131.002 USt. IdNr. - DE 132505424 > * USt. 19 % 4,56 S";
    assert.ok(istBankAbschluss({ direction: "DEBIT", purpose: zweck, counterpartyName: "11,98400% * Sollzins 3101 0,00H" }));
    assert.ok(istBankAbschluss({ direction: "DEBIT", purpose: "siehe Anlage 1 PN:905", counterpartyName: null }));
    assert.ok(!istBankAbschluss({ direction: "DEBIT", purpose: "Qonto Abonnement / Zusatzgebühren", counterpartyName: "Qonto" }));
    assert.ok(!istBankAbschluss({ direction: "CREDIT", purpose: zweck, counterpartyName: null }));
    const posten = bankAbschlussPosten(zweck);
    // Ohne die gesondert abgebuchte Umsatzsteuer ergeben die Posten genau die Abbuchung (24,00).
    assert.equal(posten.filter((p) => !p.text.startsWith("Umsatzsteuer")).reduce((s, p) => s + p.betragCents, 0), 2400);
    assert.ok(posten.some((p) => p.text === "Kontoführungsentgelt" && p.betragCents === 690));
    assert.deepEqual(bankAbschlussKopf(zweck), { zeitraum: "30.12.2025 – 31.01.2026", rechnungNr: "0002678900.20260131.002" });
  });

  await test("Fälligkeit: nächster Fälligkeitstag aus den Verträgen, anteilig bei Einzug", () => {
    const tag = (x: string) => new Date(`${x}T00:00:00Z`);
    const heute = tag("2026-10-29");
    const f = naechsteFaelligkeiten(
      [
        { billingDay: 1, monthlyRentCents: 47000, startDate: tag("2026-01-01"), endDate: null },
        { billingDay: 1, monthlyRentCents: 47000, startDate: tag("2026-09-01"), endDate: tag("2026-10-31") },
        { billingDay: 1, monthlyRentCents: 47000, startDate: tag("2026-11-10"), endDate: null },
      ],
      heute,
    );
    assert.equal(f[0].datum.toISOString().slice(0, 10), "2026-11-01");
    assert.equal(f[0].anzahl, 1, "Ausgezogene zahlen im November nicht");
    assert.equal(f[1].datum.toISOString().slice(0, 10), "2026-11-10");
    assert.equal(f[1].summeCents, 21 * 1567, "Einzug am 10.: anteilig 21 Tage");
    assert.equal(tageBis(heute, f[0].datum), 3);
    // Mitternacht in Berlin (Winterzeit) = 23 Uhr UTC am Vortag.
    assert.equal(berlinMitternacht(tag("2026-11-01")).toISOString(), "2026-10-31T23:00:00.000Z");
  });

  console.log("\nPostfach");

  await test("Postfach: Beträge aus Rechnungstext, Summenzeile zuerst, Datum ist kein Betrag", () => {
    const text = [
      "Stadtwerke Erlangen  Rechnungsdatum 03.09.2026",
      "Arbeitspreis 512,40 €",
      "Grundpreis 34,10 €",
      "MwSt 19 % 104,36 €",
      "Gesamtbetrag 650,86 €",
      "Fällig am 15.09.2026",
    ].join("\n");
    const b = betraegeAusText(text);
    assert.equal(b[0], 65086);
    assert.ok(b.includes(51240));
    assert.ok(!b.includes(1509), "Datum 15.09 ist kein Betrag");
    assert.equal(betraegeAusText("Total: 1.234,56 EUR")[0], 123456);
    assert.equal(betraegeAusText("Amount due $1,234.56")[0], 123456);
    assert.equal(betraegeAusText("Zu zahlen: 28,56")[0], 2856);
  });

  await test("Postfach: Rechnungsdatum, Rechnung und Kündigung erkennen", () => {
    assert.equal(datumAusText("Kunde 4711\nRechnungsdatum: 03.09.2026\nLieferung 01.08.2026")?.toISOString().slice(0, 10), "2026-09-03");
    assert.equal(datumAusText("ohne Datum"), null);
    assert.ok(istRechnung("Ihre Rechnung 448317166"));
    assert.ok(istRechnung(null, "Abschlagsplan 2026"));
    assert.ok(!istRechnung("Newsletter Oktober", "Angebote der Woche"));
    assert.ok(istKuendigung("Kündigung zum 15.11.2026"));
    assert.ok(istKuendigung("Kuendigung Zimmer"));
    assert.ok(istKuendigung(null, "I want to terminate my rental agreement"));
    assert.ok(istKuendigung("Dorëheqje nga banesa"));
    assert.ok(!istKuendigung("Frage zur Waschmaschine"));
  });

  await test("Postfach: nur echte Anhänge ablegen, Logos und HTML nicht", () => {
    assert.equal(anhangTyp("rechnung.pdf", "application/octet-stream"), "application/pdf");
    assert.equal(anhangTyp("seite.html", "text/html"), null);
    assert.ok(anhangBehalten({ dateiname: "r.pdf", mimeType: "application/pdf", groesse: 5000, eingebettet: true }));
    assert.ok(!anhangBehalten({ dateiname: "logo.png", mimeType: "image/png", groesse: 8000, eingebettet: true }));
    assert.ok(anhangBehalten({ dateiname: "foto.jpg", mimeType: "image/jpeg", groesse: 900_000, eingebettet: false }));
    assert.ok(!anhangBehalten({ dateiname: "x.exe", mimeType: "application/x-msdownload", groesse: 9000, eingebettet: false }));
  });

  await test("Postfach: Beleg findet seine Abbuchung – eindeutig oder gar nicht", () => {
    const tag = (s: string) => new Date(`${s}T00:00:00Z`);
    const kandidaten = [
      { id: "estw", betragCents: 66400, datum: tag("2026-09-30"), gegenpartei: "ESTW - ERLANGER STADTWERKE AG", zweck: null },
      { id: "ikea", betragCents: 79696, datum: tag("2026-07-03"), gegenpartei: "IKEA DEUTSCHLAND GMBH", zweck: null },
      { id: "o2a", betragCents: 2856, datum: tag("2026-08-13"), gegenpartei: "Telefonica Germany", zweck: null },
      { id: "o2b", betragCents: 2856, datum: tag("2026-09-14"), gegenpartei: "Telefonica Germany", zweck: null },
    ];
    const woerter = absenderWoerter("rechnung@ikea.de", "IKEA Deutschland");
    assert.ok(woerter.includes("ikea"));
    assert.equal(passendeAusgabe({ betraege: [79696], datum: tag("2026-07-01"), absenderWoerter: woerter }, kandidaten), "ikea");
    // Gleicher Betrag zweimal: das naehere Datum gewinnt.
    assert.equal(passendeAusgabe({ betraege: [2856], datum: tag("2026-09-05"), absenderWoerter: ["telefonica"] }, kandidaten), "o2b");
    // Betrag passt, aber viel zu weit weg.
    assert.equal(passendeAusgabe({ betraege: [79696], datum: tag("2026-01-01"), absenderWoerter: [] }, kandidaten), null);
    // Kein Betrag passt.
    assert.equal(passendeAusgabe({ betraege: [12345], datum: tag("2026-09-01"), absenderWoerter: [] }, kandidaten), null);
    // Zwei gleiche Kandidaten, gleich weit weg, kein Name: nicht raten.
    const zwei = [
      { id: "a", betragCents: 5000, datum: tag("2026-09-10"), gegenpartei: "X", zweck: null },
      { id: "b", betragCents: 5000, datum: tag("2026-09-11"), gegenpartei: "Y", zweck: null },
    ];
    assert.equal(passendeAusgabe({ betraege: [5000], datum: tag("2026-09-10"), absenderWoerter: [] }, zwei), null);
  });

  await test("Postfach: Rechnungsnummer und Einzug entscheiden bei gleichem Monatsbetrag", () => {
    const tag = (x: string) => new Date(`${x}T00:00:00Z`);
    const rechnung = "Rechnungsdatum 13.10.2026\nRechnungsnummer 478753781/37\nRechnungsbetrag (in EUR inkl. MwSt.) 28,56\nDer offene Rechnungsbetrag wird von dem Konto IBAN DEXX am 13.11.2026\neingezogen.";
    assert.equal(rechnungsnummerAusText(rechnung), "478753781/37");
    assert.equal(einzugAusText(rechnung)?.toISOString().slice(0, 10), "2026-11-13");
    const kandidaten = [
      { id: "okt", betragCents: 2856, datum: tag("2026-10-12"), gegenpartei: "Telefónica", zweck: "Kd-Nr.:40674991,Rg-Nr.:469067626/37,o2 BUSINESS SAGT DANKE" },
      { id: "nov", betragCents: 2856, datum: tag("2026-11-13"), gegenpartei: "Telefónica", zweck: "Kd-Nr.:40674991,Rg-Nr.:478753781/37,o2 BUSINESS SAGT DANKE" },
    ];
    const beleg = { betraege: [2856], datum: tag("2026-10-13"), absenderWoerter: ["telefonica"], rechnungsnummer: "478753781/37", einzug: tag("2026-11-13") };
    assert.equal(passendeAusgabe(beleg, kandidaten), "nov");
    // Noch keine November-Abbuchung: die Oktober-Abbuchung (andere Rechnung) darf es nicht werden.
    assert.equal(passendeAusgabe(beleg, [kandidaten[0]]), null);
    assert.ok(istTelefonAbbuchung({ direction: "DEBIT", counterpartyName: "Telefonica Germany", purpose: "Kd-Nr.:40674991,Rg-Nr.:448317166/37,o2 BUSINESS SAGT DANKE" }));
    assert.deepEqual(telefonNummern("Kd-Nr.:40674991,Rg-Nr.:448317166/37,o2 BUSINESS SAGT DANKE"), { kundennummer: "40674991", rechnungsnummer: "448317166/37" });
  });

  await test("Postfach: Antwort-Betreff und Adressen", () => {
    assert.equal(antwortBetreff("Rechnung"), "Re: Rechnung");
    assert.equal(antwortBetreff("AW: Rechnung"), "AW: Rechnung");
    assert.deepEqual(adressenLesen("a@b.de, c@d.de; kaputt, <e@f.de>"), ["a@b.de", "c@d.de", "e@f.de"]);
  });

  await test("Objektmiete: 3. Werktag mit bayerischen Feiertagen", () => {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    assert.equal(iso(ostersonntag(2026)), "2026-04-05");
    assert.ok(feiertageBayern(2026).has("2026-06-04")); // Fronleichnam
    // November 2026: 1.11. Sonntag und Allerheiligen -> Mo 2., Di 3., Mi 4.
    assert.equal(iso(nterWerktag(2026, 11, 3)), "2026-11-04");
    // Dezember 2026: Di 1., Mi 2., Do 3.
    assert.equal(iso(faelligAm({ faelligArt: "WERKTAG", faelligTag: 3 }, 2026, 12)), "2026-12-03");
    // Januar 2027: 1.1. Feiertag (Fr), 6.1. Hl. Drei Koenige -> Mo 4., Di 5., Do 7.
    assert.equal(iso(nterWerktag(2027, 1, 3)), "2027-01-07");
    // Samstag zaehlt nicht: August 2026 beginnt am Samstag -> Mo 3., Di 4., Mi 5.
    assert.equal(iso(nterWerktag(2026, 8, 3)), "2026-08-05");
    assert.equal(iso(faelligAm({ faelligArt: "TAG", faelligTag: 31 }, 2026, 11)), "2026-11-30");
  });

  await test("Objektmiete: anteiliger erster Monat und Zahlungen nach Monat im Zweck", () => {
    const tag = (x: string) => new Date(`${x}T00:00:00Z`);
    // Nuernberger Str. 149: 2.499 EUR ab 07.09.2026 - September anteilig 24 Tage.
    const v = { id: "nbg", betragCents: 249900, faelligArt: "WERKTAG", faelligTag: 3, beginn: tag("2026-09-07"), ende: null };
    const monate = vertragsMonate(v, tag("2026-06-01"), tag("2026-12-31"));
    assert.equal(monate[0].monat, 9);
    assert.equal(monate[0].sollCents, 199920);
    assert.equal(monate[0].faellig.toISOString().slice(0, 10), "2026-09-07");
    const stand = monateMitZahlungen(monate, [{ id: "z1", datum: tag("2026-10-21"), betragCents: 199920, zweck: "Miete 09/2026 Nuernberger Str. 149 Bamberg (anteilig ab 07.09.)" }], tag("2026-11-04"));
    assert.deepEqual(stand.map((m) => `${m.monat}:${m.status}`), ["9:BEZAHLT", "10:UEBERFAELLIG", "11:OFFEN", "12:OFFEN"]);
  });

  await test("Objektmiete: Vorauszahlung Ende Vormonat zaehlt fuer den Folgemonat", () => {
    const tag = (x: string) => new Date(`${x}T00:00:00Z`);
    const v = { id: "stm", betragCents: 1011500, faelligArt: "WERKTAG", faelligTag: 3, beginn: tag("2026-01-01"), ende: tag("2026-12-31") };
    const monate = vertragsMonate(v, tag("2026-06-01"), tag("2026-11-30"));
    const zahlungen = ["2026-06-01", "2026-06-29", "2026-07-29", "2026-08-29", "2026-09-29"].map((d, i) => ({ id: `z${i}`, datum: tag(d), betragCents: 1011500, zweck: "Miete St. Michael 27" }));
    const stand = monateMitZahlungen(monate, zahlungen, tag("2026-11-04"));
    assert.deepEqual(stand.map((m) => m.status), ["BEZAHLT", "BEZAHLT", "BEZAHLT", "BEZAHLT", "BEZAHLT", "OFFEN"]);
  });

  await test("Objektmiete: Ueberweisung dem richtigen Vertrag zuordnen", () => {
    assert.ok(passtZumVertrag("kalb+martinet", { counterpartyName: "Christian Kalb", purpose: "Christian Kalb Dr. Martinet Str. 3" }));
    assert.ok(!passtZumVertrag("kalb+martinet", { counterpartyName: "Christian Kalb", purpose: "Miete 09/2026 Nuernberger Str. 149" }));
    const oben = { id: "og", betragCents: 214200, kennung: "1. OG" };
    const klein = { id: "zi", betragCents: 77350, kennung: "1-Zimmer" };
    assert.equal(zahlungVerteilen([oben, klein], { amountCents: -214200, purpose: "Miete 10/2026 Dechsendorfer Str. 5 Hinterhaus 1. OG" })[0].vertrag.id, "og");
    assert.equal(zahlungVerteilen([oben, klein], { amountCents: -77350, purpose: "Miete 10/2026 Dechsendorfer Str. 5 Hinterhaus 1-Zimmer" })[0].vertrag.id, "zi");
    // Zwei gleiche Wohnungen in einer Ueberweisung: wird aufgeteilt.
    const eg = { id: "eg", betragCents: 142800, kennung: "EG" };
    const og = { id: "og2", betragCents: 142800, kennung: "1. OG" };
    const geteilt = zahlungVerteilen([eg, og], { amountCents: -285600, purpose: "Miete November Strullendorf" });
    assert.deepEqual(geteilt.map((g) => [g.vertrag.id, g.betragCents]), [["eg", 142800], ["og2", 142800]]);
  });

  await test("Einladung: Text in jeder Sprache mit Link, ohne Bett", () => {
    const a = { vorname: "Arben", objekt: "Sankt Michael 27, Erlangen", lage: "Erdgeschoss", einzug: "01.12.2026", miete: "470,00 €", link: "https://x/vertrag/abc?sprache=sq", vermieter: "Wohnwerk" };
    for (const s of EINLADUNG_SPRACHEN) {
      const text = einladungText(s, a);
      assert.ok(text.includes(a.link), s);
      assert.ok(text.includes("Arben") && text.includes("470,00 €"), s);
      assert.ok(!/Bett/.test(text), s);
    }
    assert.ok(einladungText("sq", a).startsWith("Përshëndetje"));
    assert.equal(spracheAusNationalitaet("Kosovarisch"), "sq");
    assert.equal(spracheAusNationalitaet("rumänisch"), "ro");
    assert.equal(spracheAusNationalitaet(null), "de");
  });

  await test("Unterschriftsseite: alle Sprachen vollständig", () => {
    assert.deepEqual(vertragSprachenVollstaendig(), []);
    assert.equal(vertragText("sq")("fehltNoch", { felder: "Emri" }), "Të lutem plotëso: Emri");
    assert.equal(vertragText("xx")("vorname"), "Vorname");
  });

  await test("Vertrag: Übersetzung vollständig, unbekannte Texte bleiben deutsch", () => {
    const quelle = readFileSync(join(__dirname, "../src/components/contract-view.tsx"), "utf8");
    const beschriftungen = [...new Set([...quelle.matchAll(/\bt\("([^"]+)"/g)].map((m) => m[1]))].filter((b) => b !== "\\n");
    assert.deepEqual(vertragsuebersetzungVollstaendig(beschriftungen), []);
    const sq = vertragsuebersetzung("sq")!;
    const bedingungen = sq.bedingungen("1. Mietgegenstand: Überlassen wird der oben bezeichnete Schlafplatz im genannten Zimmer zur alleinigen Nutzung. Küche, Bad und Aufenthaltsräume werden gemeinschaftlich mit den übrigen Bewohnern genutzt.\r\n11. Neu: nur deutsch");
    assert.ok(bedingungen[0].startsWith("1. Objekti i qirasë"));
    assert.equal(bedingungen[1], "11. Neu: nur deutsch");
    assert.equal(vertragsuebersetzung("de"), null);
    assert.equal(sq.beschriftung("zum {tag}. eines Monats im Voraus", { tag: 1 }), "deri më 1 të çdo muaji, paraprakisht");
  });

  await test("Zusatzblatt Hausregeln/Mülltrennung: alle Sprachen vollständig, genau eine Seite", async () => {
    const de = zusatzTexte("de");
    for (const sprache of KAUTION_SPRACHEN) {
      const ue = zusatzTexte(sprache);
      assert.equal(ue.regeln.length, de.regeln.length, sprache);
      for (const [art, tonne] of Object.entries(de.tonnen)) {
        assert.equal(Boolean(ue.tonnen[art as keyof typeof de.tonnen].nicht), Boolean(tonne.nicht), `${sprache} ${art}`);
      }
      const pdf = await renderZusatzblaetter({ sprache, mieter: "Idrit Yzeiraj", objekt: "Birkenweg 6, Etzelskirchen", vertragsnummer: "MV-2026-0072" });
      assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1, sprache);
    }
  });

  await test("Wohnungsgeberbestätigung: eine Seite, auch mit fremdem Eigentümer", async () => {
    for (const istEigentuemer of [true, false]) {
      const pdf = await renderWohnungsgeberbestaetigung({
        wohnungsgeber: { name: "Wohnwerk Immobilien A² eGbR", anschrift: "Noetherstr. 61, 91058 Erlangen" },
        istEigentuemer,
        eigentuemer: istEigentuemer ? null : { name: "Max Müller", anschrift: "Hauptstr. 1, 91054 Erlangen" },
        wohnung: { anschrift: "Birkenweg 6, 91315 Höchstadt a.d. Aisch", lage: "Erdgeschoss" },
        meldebehoerde: "Höchstadt a.d. Aisch",
        art: "EINZUG",
        datum: "29.11.2026",
        personen: [{ familienname: "Guri", vornamen: "Esljan", geburtsdatum: "18.02.1996" }],
        ortDatum: "Erlangen, 27.11.2026",
      });
      assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
    }
  });

  await test("Bank-Zugang: Einladungs- und Code-Mail", () => {
    const e = einladungMail({ name: "A <B>", link: "https://x.test/bank/anmelden", absender: "Wohnwerk", fuss: "Fuss" });
    assert.ok(e.html.includes("https://x.test/bank/anmelden") && e.text.includes("https://x.test/bank/anmelden"));
    assert.ok(e.html.includes("A &lt;B&gt;") && !e.html.includes("<B>"));
    assert.equal(anredeZeile("Axel Geier", "Herr"), "Guten Tag Herr Geier,");
    assert.equal(anredeZeile("Anna Maria Schmitt", "Frau"), "Guten Tag Frau Schmitt,");
    assert.equal(anredeZeile("Axel Geier", null), "Guten Tag Axel Geier,");
    assert.ok(einladungMail({ name: "Axel Geier", anrede: "Herr", link: "l", absender: "W", fuss: "F" }).text.startsWith("Guten Tag Herr Geier,"));
    const c = codeMail({ name: "A", code: "012345", absender: "Wohnwerk", fuss: "Fuss" });
    assert.ok(c.subject.includes("012345") && c.text.includes("012345") && c.html.includes("012345"));
  });

  await test("Zeiterfassung: Berliner Zeit, Pausen, Summen", () => {
    // Winterzeit (UTC+1) und Sommerzeit (UTC+2)
    assert.equal(berlinZuDatum("2026-12-02", "07:30")!.toISOString(), "2026-12-02T06:30:00.000Z");
    assert.equal(berlinZuDatum("2026-07-01", "07:30")!.toISOString(), "2026-07-01T05:30:00.000Z");
    assert.deepEqual(datumZuBerlin(new Date("2026-12-02T06:30:00Z")), { tag: "2026-12-02", uhrzeit: "07:30" });
    assert.deepEqual(datumZuBerlin(new Date("2026-12-31T23:30:00Z")), { tag: "2027-01-01", uhrzeit: "00:30" });
    // Umstellungstag 29.03.2026: 01:30 noch Winterzeit, 03:30 schon Sommerzeit
    assert.equal(berlinZuDatum("2026-03-29", "01:30")!.toISOString(), "2026-03-29T00:30:00.000Z");
    assert.equal(berlinZuDatum("2026-03-29", "03:30")!.toISOString(), "2026-03-29T01:30:00.000Z");
    assert.equal(berlinZuDatum("2026-13-01", "07:00"), null);
    assert.equal(berlinZuDatum("2026-12-02", "25:00"), null);
    const g = monatsGrenzen("2026-12")!;
    assert.equal(g.von.toISOString(), "2026-11-30T23:00:00.000Z");
    assert.equal(g.bis.toISOString(), "2026-12-31T23:00:00.000Z");
    assert.equal(monatVerschieben("2026-12", 1), "2027-01");
    assert.equal(monatVerschieben("2026-01", -1), "2025-12");
    assert.equal(gesetzlichePause(6 * 60), 0);
    assert.equal(gesetzlichePause(6 * 60 + 1), 30);
    assert.equal(gesetzlichePause(9 * 60 + 1), 45);
    const b = berlinZuDatum("2026-12-02", "07:00")!;
    assert.equal(nettoMinuten(b, berlinZuDatum("2026-12-02", "16:00")!, 30), 510);
    assert.equal(nettoMinuten(b, null, 30), 0);
    assert.equal(stundenText(510), "8:30");
    assert.equal(dezimalStunden(510), "8,50");
    assert.equal(csvFeld('a;b"c'), '"a;b""c"');
  });

  await test("Vertrag: Absatz 4 nennt die vereinbarte Kaution, auch übersetzt", () => {
    const klauseln = "3. Miete: …\r\n4. Kaution: Die Kaution beträgt 470,00 € und ist vor Bezug zu hinterlegen. Bleibt eine Miete ganz oder teilweise aus, wird die Kaution ausdrücklich mit der offenen Miete verrechnet; der Mieter muss die Kaution danach wieder auf den vollen Betrag auffüllen. Nach ordnungsgemäßer Rückgabe des Schlafplatzes und Ausgleich aller Forderungen wird die restliche Kaution zurückgezahlt.\r\n5. Nutzung: …";
    assert.equal(euroText(65000), "650,00 €");
    assert.equal(euroText(120000), "1.200,00 €");
    const mit650 = kautionsKlauseln(klauseln, 65000);
    assert.ok(mit650.includes("Die Kaution beträgt 650,00 €") && !mit650.includes("470,00"));
    assert.ok(mit650.startsWith("3. Miete") && mit650.includes("5. Nutzung"));
    assert.ok(kautionsKlauseln(klauseln, 0).includes(KEINE_KAUTION));
    assert.equal(kautionsKlauseln(klauseln, 47000), klauseln);
    const sq = vertragsuebersetzung("sq")!.bedingungen(mit650);
    assert.ok(sq[1].startsWith("4. Depozita: Depozita është 650,00 €"), sq[1]);
    const en = vertragsuebersetzung("en")!.bedingungen(kautionsKlauseln(klauseln, 120000));
    assert.ok(en[1].startsWith("4. Deposit: The deposit is €1,200.00"), en[1]);
    assert.equal(vertragsuebersetzung("hu")!.bedingungen(kautionsKlauseln(klauseln, 0))[1], "4. Kaució: Kauciót nem számítunk fel.");
  });

  await test("Vertrag: ganze Wohnung und Befristung", () => {
    const klauseln = "1. Mietgegenstand: Überlassen wird der oben bezeichnete Schlafplatz im genannten Zimmer zur alleinigen Nutzung.\r\n4. Kaution: Die Kaution beträgt 470,00 € und ist … Rückgabe des Schlafplatzes …\r\n7. Rückgabe: Der Schlafplatz ist zum Vertragsende besenrein und geräumt zurückzugeben.\r\n10. Schlussbestimmungen: …";
    const v = vertragstexte({ intro: "x", clauses: klauseln, depositCents: 65000, ganzeWohnung: true, endDate: new Date("2027-01-31T00:00:00Z") });
    assert.equal(v.intro, INTRO_WOHNUNG);
    assert.ok(v.clauses.startsWith(KLAUSEL1_WOHNUNG));
    assert.ok(!v.clauses.includes("Schlafplatz"), v.clauses);
    assert.ok(v.clauses.includes("650,00 €") && v.clauses.includes("Rückgabe der Wohnung") && v.clauses.includes("Die Wohnung ist zum Vertragsende"));
    assert.ok(v.clauses.includes("11. Befristung und Verlängerung: Das Mietverhältnis ist bis zum 31.01.2027 befristet."));
    const normal = vertragstexte({ intro: "x", clauses: klauseln, depositCents: 47000 });
    assert.equal(normal.clauses, klauseln);
    assert.equal(normal.intro, "x");
  });

  await test("Zahlungsübersicht: sofort und monatlich", async () => {
    const p = zahlungsplan({ startDate: new Date("2026-12-16T00:00:00Z"), endDate: new Date("2027-01-31T00:00:00Z"), monthlyRentCents: 65000, depositCents: 65000, billingDay: 1 });
    assert.equal(p.sofortTitel, "bis zum Einzug am 16.12.2026");
    assert.deepEqual(p.posten.map((x) => x.betragCents), [65000, 34672]);
    assert.equal(p.posten[1].text, "Miete Dezember 2026 (anteilig)");
    assert.equal(p.laufend?.titel, "ab 1. Januar 2027");
    assert.ok(p.laufend?.text.includes("Mietende 31.01.2027"));
    const voll = zahlungsplan({ startDate: new Date("2027-01-01T00:00:00Z"), endDate: null, monthlyRentCents: 47000, depositCents: 0, billingDay: 1 });
    assert.deepEqual(voll.posten.map((x) => [x.text, x.betragCents]), [["Miete Januar 2027", 47000]]);
    assert.equal(voll.laufend?.titel, "ab 1. Februar 2027");
    const kurz = zahlungsplan({ startDate: new Date("2026-12-16T00:00:00Z"), endDate: new Date("2026-12-31T00:00:00Z"), monthlyRentCents: 47000, depositCents: 47000, billingDay: 1 });
    assert.equal(kurz.laufend, null);
    const pdf = await renderZahlungsuebersicht({ mieter: "A", vertragsnummer: "MV", objekt: "O", sofort: { titel: p.sofortTitel, posten: p.posten }, laufend: p.laufend, bank: { empfaenger: "W", iban: "DE00" }, verwendungszweck: "WW-1" });
    assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
  });

  console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen\n`);
  if (failed > 0) process.exit(1);
}

main();
