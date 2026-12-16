import type { IAppNodeConfiguration, IAppFileReference, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { DocumentService } from "../documents/documentService.js";
import type { ISlotOverrides } from "herp-blocks";
import type { IPdfOutput, PdfALevel } from "../pdf/finish.js";
import { readAttachments } from "../pdf/attachments.js";
import { PDFA_LEVELS, isPdfALevel } from "../pdf/finish.js";
import { checkXmpFragment } from "../pdf/xmp.js";

/**
 * @file The workflow node "Create PDF": takes a template key and the record the
 * workflow fetched, renders the document and parks the file for the core's
 * Add-asset node. Field contracts, input normalization (slot overrides, scopes,
 * PDF/A level, attachments, XMP) and the execute handler live here; rendering
 * is the DocumentService's job.
 *
 * PDF/A, attachments and XMP are generic: the node knows PDF/A-3b, embedded
 * files and XMP descriptions, never what a caller puts into them (an invoice
 * app hands in its factur-x.xml and the Factur-X descriptions). Every one of
 * them is checked before anything is rendered, so a wrong input fails the node
 * with a message and costs no Gotenberg call.
 */

const BUNDLE = "Bundle.6aaceb5a06354c0158ed3599";

export const NODE_NAME = "createPdf";

export interface ICreatePdfConfig {
    /** Machine name of the template — the JOB'S TENANT decides which record that is. */
    templateKey?: string;
    /** An exact template record; pins one tenant's, so only for a single-tenant workflow. */
    template?: string;
    /** "PDF/A-3b" makes the document PDF/A; empty (or "none") leaves it a plain pdf. */
    pdfa?: string;
}

export interface ICreatePdfInputs {
    /** The record the document is about — fetched by the workflow, not here. */
    data?: unknown;
    /** Further named sources for the template, e.g. `{ totals: <documentTotals outputs> }`. */
    scopes?: unknown;
    /** Edited slot texts, keyed by slot key (the ask-user step's value). */
    overrides?: unknown;
    /** Filename of the produced file; a default is derived when absent. */
    filename?: string;
    currentUser?: unknown;
    /** The job's tenant — templates, stationery and assets are read in it. */
    tenant?: unknown;
    /** Files embedded into the pdf: `{ filename, content | contentBase64, mimeType, description?,
     *  relationship?, modDate? }[]` (see readAttachments). */
    attachments?: unknown;
    /** rdf:Description elements added to the document's XMP metadata unchanged. */
    xmp?: unknown;
}

export interface ICreatePdfOutputs extends Record<string, unknown> {
    /** File reference — the core's Add-asset node fetches the bytes. */
    pdf: IAppFileReference;
    filename: string;
    size: number;
}

/** The slices of the app this node needs (mockable in specs). */
export interface ICreatePdfHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(
        configuration: IAppNodeConfiguration,
    ): HerpAppNode<TInputs, TOutputs, TConfig>;
    file(
        data: Buffer,
        options: { filename: string; contentType?: string; ttlMs?: number },
    ): Promise<IAppFileReference>;
}

// Same hid scheme as the core's node fields: the designer renders node
// contracts through <Form>, whose widgets dereference `_hid`.
const field = (name: string, fieldType: string, label: string, optional = false, extra: Partial<IField> = {}): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...extra,
} as IField);

/** Slot overrides as the ask-user step delivers them: an object, or the JSON
 *  string a text widget stored. Anything else is ignored rather than failing
 *  a document over a stray value. */
export function readOverrides(raw: unknown): ISlotOverrides {
    const source = typeof raw === "string" && raw.trim().length > 0 ? safeParse(raw) : raw;
    if (!source || typeof source !== "object" || Array.isArray(source)) return {};
    const overrides: ISlotOverrides = {};
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
        if (typeof value === "string") overrides[key] = value;
    }
    return overrides;
}

function safeParse(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch {
        return undefined;
    }
}

/** Named sources as the workflow hands them in: an object of objects. Anything
 *  else is no source — a template reading it prints nothing. */
export function readScopes(raw: unknown): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    return raw as Record<string, unknown>;
}

/** The PDF/A level of the configuration; undefined for none. Throws on a level the app does not know. */
export function readPdfa(raw: unknown): PdfALevel | undefined {
    if (raw === undefined || raw === null || raw === "" || raw === "none") return undefined;
    if (isPdfALevel(raw)) return raw;
    const levels = Object.keys(PDFA_LEVELS).map((level) => `"${level}"`).join(" or ");
    throw new Error(`pdfa must be ${levels} or empty, not "${String(raw)}"`);
}

/** The caller's XMP descriptions, unchanged; undefined for none. Throws when they cannot go into the packet. */
export function readXmp(raw: unknown): string | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== "string") throw new Error("xmp must be a text (rdf:Description elements)");
    if (raw.trim().length === 0) return undefined;
    const problem = checkXmpFragment(raw);
    if (problem) throw new Error(problem);
    return raw;
}

/** What the document gets after it is printed, read from the node's configuration and inputs. */
function readOutput(config: ICreatePdfConfig | undefined, inputs: ICreatePdfInputs, title: string): IPdfOutput {
    try {
        const pdfa = readPdfa(config?.pdfa);
        const attachments = readAttachments(inputs.attachments);
        const xmp = readXmp(inputs.xmp);
        return {
            ...(pdfa ? { pdfa } : {}),
            ...(attachments.length > 0 ? { attachments } : {}),
            ...(xmp !== undefined ? { xmp } : {}),
            title,
        };
    } catch (e) {
        throw new Error(`Node "${NODE_NAME}": ${e instanceof Error ? e.message : String(e)}`);
    }
}

/** A filename that survives a file system and a mail attachment. */
export function sanitizeFilename(name: string): string {
    const cleaned = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").trim();
    const base = cleaned.length > 0 ? cleaned : "document";
    return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

/**
 * Workflow node "createPdf": renders a template with the data the workflow
 * fetched and parks the pdf for the core's Add-asset node.
 *
 * SYNCHRONOUS, with a two-minute endpoint budget rather than the engine's
 * 30 s default. The async
 * protocol would park the job, but its only channel back is the resume
 * payload — there is no way to report a FAILED async execution, so a
 * Gotenberg that is down or a template that is broken would wake the job with
 * empty outputs and the workflow would carry on as if a document existed. A
 * failing http response fails the node with its message, which is worth more
 * than a freed runner slot.
 *
 * It never writes an asset itself — the core does, under the job's identity,
 * so the document names the person who triggered it.
 */
export function registerCreatePdfNode(
    host: ICreatePdfHost,
    documents: DocumentService,
): HerpAppNode<ICreatePdfInputs, ICreatePdfOutputs, ICreatePdfConfig> {
    const node = host.node<ICreatePdfInputs, ICreatePdfOutputs, ICreatePdfConfig>({
        name: NODE_NAME,
        label: "Create PDF",
        description: "Renders a PDF template with the given record and hands the file to the workflow",
        icon: "picture_as_pdf",
        // Chromium start-up, render and the letterhead merge — well over the
        // engine's 30 s default for a batch of pages.
        timeout: 120_000,
        configuration: {
            templateKey: field("templateKey", "string", "Template key", true, {
                description: "Machine name of the template (e.g. \"offer\"). The template is taken from the "
                    + "job's tenant, so one workflow serves tenants whose documents differ; a tenant "
                    + "without one falls back to the default tenant's",
            }),
            template: field("template", "reference", "Template (pinned)", true, {
                reference: { type: "Content__pdf__pdfTemplate" },
                description: "One exact template record instead of the key — it belongs to one tenant, "
                    + "so use it only in a workflow that serves a single tenant",
            }),
            pdfa: field("pdfa", "enumeration", "PDF/A", true, {
                items: Object.fromEntries(Object.keys(PDFA_LEVELS).map((level) => [level, level])),
                description: "Makes the document an archivable PDF/A file. PDF/A-3b may carry attachments, "
                    + "for example the XML of an e-invoice. Empty prints a plain PDF",
            }),
        },
        inputs: {
            data: field("data", "unknown", "Record", true),
            scopes: field("scopes", "unknown", "Further sources", true),
            overrides: field("overrides", "unknown", "Edited texts", true),
            filename: field("filename", "string", "Filename", true),
            currentUser: field("currentUser", "unknown", "Current user", true),
            tenant: field("tenant", "unknown", "Tenant", true),
            attachments: field("attachments", "unknown", "Attachments", true, {
                description: "Files embedded into the PDF, a list of { filename, content (text) or contentBase64, "
                    + "mimeType, description, relationship (Data, Source, Alternative, Supplement, Unspecified), modDate }",
            }),
            xmp: field("xmp", "string", "XMP metadata", true, {
                description: "rdf:Description elements added unchanged to the XMP metadata of the PDF, "
                    + "for example a schema with its PDF/A extension schema",
            }),
        },
        outputs: {
            pdf: field("pdf", "unknown", "PDF file"),
            filename: field("filename", "string", "Filename"),
            size: field("size", "number", "Size in bytes"),
        },
    });

    node.onExecute(async (request) => {
        const key = typeof request.config?.templateKey === "string" ? request.config.templateKey.trim() : "";
        const hid = typeof request.config?.template === "string" ? request.config.template.trim() : "";
        if (!key && !hid) {
            throw new Error(`Node "${NODE_NAME}": a template key (or a pinned template) is required`);
        }

        const filename = sanitizeFilename(
            typeof request.inputs.filename === "string" && request.inputs.filename.trim().length > 0
                ? request.inputs.filename
                : "document",
        );
        // Checked before anything is rendered: a wrong input costs no Gotenberg call.
        const output = readOutput(request.config, request.inputs, filename.replace(/\.pdf$/i, ""));

        const pdf = await documents.pdf({
            // The key wins: a workflow that names both means the key, and the pinned record is
            // what someone left behind while moving to keys.
            template: key ? { key } : { hid },
            tenant: typeof request.inputs.tenant === "string" ? request.inputs.tenant : undefined,
            data: request.inputs.data,
            scopes: readScopes(request.inputs.scopes),
            currentUser: request.inputs.currentUser,
            overrides: readOverrides(request.inputs.overrides),
        }, output);
        // Parked, not returned: the bytes stay here and the core's Add-asset
        // node fetches them, so the persisted job context carries a handle
        // instead of a document.
        const file = await host.file(pdf, { filename, contentType: "application/pdf" });

        return { outputs: { pdf: file, filename, size: pdf.length } };
    });

    return node;
}
