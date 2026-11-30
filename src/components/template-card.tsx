import { Badge, Card, Field } from "./ui";
import { ConfirmButton } from "./interactive";
import {
  PLACEHOLDERS,
  TEMPLATE_KIND,
  TEMPLATE_KIND_LABEL,
  coversLandlordConfirmation,
  parseFieldMap,
  parseFieldNames,
} from "@/lib/pdf-template";
import {
  deletePropertyTemplate,
  savePropertyTemplateMapping,
  uploadPropertyTemplate,
} from "@/app/actions/properties";
import { oberflaeche } from "@/lib/i18n";

type Template = {
  id: string;
  kind: string;
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  fieldNames: string;
  fieldMap: string;
  uploadedAt: Date;
};

const GRUPPEN = [...new Set(PLACEHOLDERS.map((p) => p.group))];

/**
 * Vordrucke eines Objekts. Die Wohnungsgeberbestaetigung wird nie nachgebaut,
 * sondern als Datei der zustaendigen Kommune hinterlegt und nur ausgefuellt.
 */
export async function PropertyTemplates({
  propertyId,
  templates,
}: {
  propertyId: string;
  templates: Template[];
}) {
  const { t } = await oberflaeche();
  const hatBestaetigung = templates.some((t) => coversLandlordConfirmation(t.kind));

  return (
    <Card
      title={t("Vordrucke")}
      description={t("Vordruck der Gemeinde für die Wohnungsgeberbestätigung. Der Mietvertrag ist bei jedem Objekt der digitale Wohnwerk-Vertrag – von einem kombinierten Vordruck wird nur die letzte Seite (Wohnungsgeberbestätigung) verwendet.")}
    >
      {!hatBestaetigung && (
        <div className="mb-5 rounded-xl border border-amber-200/70 bg-amber-50 px-4 py-3 text-[0.875rem] leading-relaxed text-amber-900">
          <p className="font-semibold">{t("Kein Vordruck der Gemeinde")}</p>
          <p className="mt-0.5">
            {t("Die Wohnungsgeberbestätigung entsteht als neutrales Formular nach § 19 BMG mit allen Pflichtangaben und Unterschrift. Verlangt das Meldeamt einen eigenen Vordruck, hier hochladen.")}
          </p>
        </div>
      )}

      <div className="space-y-5">
        {templates.map((template) => {
          const felder = parseFieldNames(template.fieldNames);
          const map = parseFieldMap(template.fieldMap);

          return (
            <div key={template.id} className="rounded-xl border border-ink-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[0.9rem] font-semibold text-ink-900">
                      {t(TEMPLATE_KIND_LABEL[template.kind] ?? template.kind)}
                    </p>
                    {coversLandlordConfirmation(template.kind) && (
                      <Badge tone="success">{t("§ 19 BMG erfüllt")}</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-[0.8rem] text-ink-500">
                    {t("{datei} · {seiten} Seiten · {kb} KB · {felder} Formularfelder", {
                      datei: template.fileName,
                      seiten: template.pageCount,
                      kb: Math.round(template.sizeBytes / 1024),
                      felder: felder.length,
                    })}
                  </p>
                </div>
                <form action={deletePropertyTemplate}>
                  <input type="hidden" name="id" value={template.id} />
                  <ConfirmButton
                    className="btn btn-danger btn-sm"
                    message={t("Vordruck „{name}“ wirklich entfernen?", { name: template.fileName })}
                  >
                    {t("Entfernen")}
                  </ConfirmButton>
                </form>
              </div>

              {felder.length === 0 ? (
                <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[0.82rem] text-rose-800">
                  {t("Diese PDF enthält keine Formularfelder. Wohnwerk kann sie deshalb nicht ausfüllen – sie lässt sich nur als Blankovordruck ausdrucken. Felder lassen sich in Acrobat oder LibreOffice ergänzen.")}
                </p>
              ) : (
                <form action={savePropertyTemplateMapping} className="mt-4">
                  <input type="hidden" name="id" value={template.id} />
                  <p className="mb-2 text-[0.8rem] text-ink-600">
                    {t("Welcher Wert gehört in welches Feld? Wohnwerk hat vorbelegt, was es aus den Feldnamen ableiten konnte.")}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {felder.map((feld) => (
                      <Field
                        key={feld.name}
                        label={feld.name}
                        hint={feld.pages.length ? t("Seite {seiten}", { seiten: feld.pages.join(", ") }) : undefined}
                        htmlFor={`${template.id}-${feld.name}`}
                      >
                        <select
                          id={`${template.id}-${feld.name}`}
                          name={`feld:${feld.name}`}
                          defaultValue={map[feld.name] ?? ""}
                        >
                          <option value="">{t("leer lassen")}</option>
                          {GRUPPEN.map((gruppe) => (
                            <optgroup key={gruppe} label={t(gruppe)}>
                              {PLACEHOLDERS.filter((p) => p.group === gruppe).map((p) => (
                                <option key={p.key} value={p.key}>
                                  {t(p.label)}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </Field>
                    ))}
                  </div>
                  <button type="submit" className="btn btn-secondary mt-4">
                    {t("Zuordnung speichern")}
                  </button>
                </form>
              )}
            </div>
          );
        })}
      </div>

      <form
        action={uploadPropertyTemplate}
        encType="multipart/form-data"
        className="mt-5 border-t border-ink-200 pt-5"
      >
        <input type="hidden" name="propertyId" value={propertyId} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("Art des Vordrucks")} htmlFor="kind">
            <select id="kind" name="kind" defaultValue={TEMPLATE_KIND.COMBINED}>
              <option value={TEMPLATE_KIND.COMBINED}>
                {t(TEMPLATE_KIND_LABEL[TEMPLATE_KIND.COMBINED])}
              </option>
              <option value={TEMPLATE_KIND.LANDLORD_CONFIRMATION}>
                {t(TEMPLATE_KIND_LABEL[TEMPLATE_KIND.LANDLORD_CONFIRMATION])}
              </option>
              <option value={TEMPLATE_KIND.CONTRACT}>
                {t(TEMPLATE_KIND_LABEL[TEMPLATE_KIND.CONTRACT])}
              </option>
            </select>
          </Field>
          <Field
            label={t("PDF-Datei")}
            htmlFor="file"
            hint={t("Höchstens 12 MB")}
            className="sm:col-span-2"
          >
            <input id="file" name="file" type="file" accept="application/pdf" required />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary mt-4">
          {t("Vordruck hochladen")}
        </button>
      </form>
    </Card>
  );
}
