import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { getHid } from "herp-types";
import type { IDefaultTemplate } from "./defaultTemplates.js";
import { DEFAULT_TEMPLATES } from "./defaultTemplates.js";

/**
 * @file Creates the default PDF templates of this app in the pdf app (entity pdfTemplate): the
 * order confirmation, and the quote when the feature Inquiries is installed.
 *
 * It never changes a template. When a template with the key exists, the new version is created
 * inactive next to it, under the key with the app version (`quoteV030`). So an admin gets the
 * standard version of an app update without losing a template they adapted. Without the pdf app
 * (its content type answers no list) nothing is created and the result says why.
 *
 * The task runs outside a workflow, so the records go to the installation's default tenant. The pdf
 * app falls back to the default tenant's template of a key, so every tenant prints with them until
 * it keeps its own.
 */

/** The slices of herp-connect's content client the task needs (mockable in specs). No update, no delete. */
export interface IPdfTemplatesClient {
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>>;
    createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">): Promise<T>;
}

/** A template the run created. */
export interface ICreatedTemplate {
    key: string;
    name: string;
    active: boolean;
    hid: string;
}

/** A template the run did not create, and why. */
export interface ISkippedTemplate {
    key: string;
    reason: string;
}

/** What one run did, shown as the task output on the app page. */
export interface IDefaultTemplatesResult {
    message: string;
    created: Array<ICreatedTemplate>;
    skipped: Array<ISkippedTemplate>;
}

const PDF_BUNDLE = "pdf";
const TEMPLATE_ENTITY = "pdfTemplate";

/** Fields of the pdf app's pdfTemplate (its config/fields/) the task writes. A type, not an
 *  interface: only a type fits the index signature of a content record. */
type ITemplateFields = {
    templateName: string;
    templateKey: string;
    templateDescription: string;
    templateDocument: string;
    templateActive: boolean;
};

type ITemplateRecord = IValues & ITemplateFields;

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** The key a new version gets next to an existing template: `quoteV030` for 0.3.0. Letters and
 *  digits only, because the machine-name widget of the key field keeps nothing else. */
export const versionedKey = (key: string, version: string): string => `${key}V${version.replace(/[^0-9]/g, "")}`;

/** Which of `keys` are taken by a template. Throws when the pdf app answers no list. */
async function takenKeys(client: IPdfTemplatesClient, keys: Array<string>): Promise<Set<string>> {
    const list = await client.listRaw<ITemplateRecord>(PDF_BUNDLE, TEMPLATE_ENTITY, {
        filter: JSON.stringify({ fields: { templateKey: { $in: keys } } }),
        limit: 200,
    });
    return new Set(list.data.map((record) => record.templateKey));
}

/**
 * Whether the feature Inquiries is installed. The core answers a list of an entity it does not have
 * with a plain 500, so any failure of this one list counts as "not installed" (like the customer
 * article infos in pricing/loadContext.ts). The core is reachable here: the pdf list just answered.
 */
async function hasInquiries(client: IPdfTemplatesClient): Promise<boolean> {
    try {
        await client.listRaw("ordermanagement", "inquiry", { limit: 1 });
        return true;
    } catch {
        return false;
    }
}

/** Creates the default templates that are missing. Never changes or removes a template. */
export async function createDefaultTemplates(
    client: IPdfTemplatesClient,
    version: string,
    templates: ReadonlyArray<IDefaultTemplate> = DEFAULT_TEMPLATES,
): Promise<IDefaultTemplatesResult> {
    let taken: Set<string>;
    try {
        taken = await takenKeys(client, templates.flatMap((template) => [template.key, versionedKey(template.key, version)]));
    } catch (error) {
        return {
            message: `Nothing was created: the PDF Documents app (pdf.herp.app) is not installed, or its templates cannot be read (${messageOf(error)}). Install the PDF Documents app and run this task again.`,
            created: [],
            skipped: [],
        };
    }

    const inquiries = templates.some((template) => template.needsInquiries) ? await hasInquiries(client) : false;
    const created: Array<ICreatedTemplate> = [];
    const skipped: Array<ISkippedTemplate> = [];
    const lines: Array<string> = [];

    for (const template of templates) {
        if (template.needsInquiries && !inquiries) {
            skipped.push({ key: template.key, reason: "The feature Inquiries is not installed." });
            lines.push(`Skipped "${template.key}": the feature Inquiries is not installed.`);
            continue;
        }

        const exists = taken.has(template.key);
        const key = exists ? versionedKey(template.key, version) : template.key;
        if (exists && taken.has(key)) {
            skipped.push({ key: template.key, reason: `"${template.key}" and "${key}" exist already.` });
            lines.push(`Skipped "${template.key}": "${template.key}" and "${key}" exist already.`);
            continue;
        }

        const record: ITemplateFields = {
            templateName: exists ? `${template.name} (${version})` : template.name,
            templateKey: key,
            templateDescription: exists
                ? `${template.description} The standard version of ordermanagement ${version}, created inactive because "${template.key}" exists already.`
                : template.description,
            // Indented, so it reads and edits well in the template's text field.
            templateDocument: JSON.stringify(template.document, null, 4),
            // The admin's template keeps printing: the new version waits until they switch it on.
            templateActive: !exists,
        };

        try {
            const saved = await client.createRaw<ITemplateRecord>(PDF_BUNDLE, TEMPLATE_ENTITY, record);
            created.push({ key, name: record.templateName, active: record.templateActive, hid: getHid(saved) });
            lines.push(exists
                ? `Created "${key}" inactive next to your "${template.key}". To use it, switch it on and select its key in your workflow, or move the key "${template.key}" from your template to it.`
                : `Created "${key}".`);
        } catch (error) {
            skipped.push({ key: template.key, reason: `Creating "${key}" failed: ${messageOf(error)}.` });
            lines.push(`Could not create "${key}": ${messageOf(error)}.`);
        }
    }

    return { message: lines.join(" "), created, skipped };
}
