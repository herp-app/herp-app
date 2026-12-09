import type { IDataSource, ISlotOverrides } from "herp-blocks";
import type { IPdfTemplate } from "../template/types.js";
import type { ILetterhead } from "../pdf/letterhead.js";
import type { IPdfRenderer } from "../pdf/gotenberg.js";
import type { IPdfOutput } from "../pdf/finish.js";
import { validateBlocks } from "herp-blocks";
import { pdfDocument } from "../template/documentType.js";
import { DEFAULT_LOCALE, renderTemplate } from "../template/render.js";
import { applyLetterhead } from "../pdf/letterhead.js";
import { finishPdf } from "../pdf/finish.js";
import { rasterizeFirstPage } from "../pdf/rasterize.js";

/**
 * @file One document, start to finish: template + data → html → pdf → stationery
 * → PDF/A, embedded files and XMP when the caller asks for them (see finish.ts).
 *
 * The DATA is handed in, never fetched here. The workflow's fetch node
 * already loaded the record with the job's permissions, so this app holds no
 * domain knowledge and asks for no content permissions — it only needs to
 * read its own templates and stationery, and the asset bytes it inlines.
 *
 * On the way the document's template is checked against the block registry.
 * What it finds is reported — in the preview, in the log for a pdf — not
 * refused: the live templates have to run clean before a finding may cost a
 * document. A block type the PDF cannot draw still fails the render, as it
 * always has.
 */

/** Which template to render: by key (per tenant, the normal way) or pinned by hid. */
export interface ITemplateRef {
    /** Machine name; the tenant's record of that key is taken (see HerpDocumentSource). */
    key?: string;
    /** An exact record — pins one tenant's template, so only for a single-tenant workflow. */
    hid?: string;
}

/** One page kind of a stationery: an uploaded pdf, or a designed document. */
export interface IStationeryPage {
    asset?: string;
    document?: IPdfTemplate;
}

export interface IStationery {
    first: IStationeryPage;
    following: IStationeryPage;
}

/** What the service needs from herp: templates, stationery and asset bytes. */
export interface IDocumentSource {
    /** The template document of a ref, read in `tenant`. */
    template(ref: ITemplateRef, tenant?: string): Promise<IPdfTemplate>;
    /** The stationery of a key in `tenant`; undefined when there is none. */
    stationery(key: string, tenant?: string): Promise<IStationery | undefined>;
    /** Asset bytes plus mime type, original or preview. */
    asset(hid: string, preview: boolean, tenant?: string): Promise<{ data: Buffer; contentType: string } | undefined>;
    /** The date pattern the translation of a language sets (`dateInputFormat`); undefined when it sets none. */
    datePattern?(language: string): Promise<string | undefined>;
}

/** The short date of a document whose language sets no pattern: herp's own default (see the web's dateFormats). */
export const DEFAULT_DATE_PATTERN = "dd.MM.yyyy";

export interface IRenderRequest {
    template: ITemplateRef;
    /** Tenant the job runs in — templates, stationery and assets are read in it. */
    tenant?: string;
    /** The record the document is about (scope `record`). */
    data?: unknown;
    /** Further named sources, e.g. `{ totals: … }` (see herp-blocks' bind). */
    scopes?: Record<string, unknown>;
    currentUser?: unknown;
    overrides?: ISlotOverrides;
}

/** What the preview widget shows: the document html and, under it, page 1's stationery. */
export interface IPreview {
    html: string;
    /** Page 1's letterhead as an image data URI (a browser cannot lay a pdf under html). */
    letterhead?: string;
    /** Why the letterhead is missing although the template names one. */
    warning?: string;
    /** What the block registry finds wrong with the template, one sentence each. */
    issues?: string[];
}

/** The sources a template declares as REQUIRED but was not handed. */
export function missingSources(template: IPdfTemplate, request: IRenderRequest): string[] {
    // Always available to a template, so never missing.
    const handed = new Set<string>(["currentUser", "tenant", "item"]);
    if (request.data !== undefined) handed.add("record");
    for (const name of Object.keys(request.scopes ?? {})) handed.add(name);
    return Object.entries(template.data ?? {})
        .filter(([name, source]: [string, IDataSource]) => source.required === true && !handed.has(name))
        .map(([name]) => name);
}

/** What the block registry finds wrong with a template, one sentence per issue. */
export function templateIssues(template: IPdfTemplate): string[] {
    // No styles means none to the renderer either: a style name then prints unstyled.
    return validateBlocks(template.blocks, { documentType: pdfDocument, styles: template.styles ?? {} })
        .map((issue) => `${issue.path} ${issue.message}`);
}

/** A preview with the template's issues, when there are any. */
function withIssues(preview: IPreview, issues: string[]): IPreview {
    return issues.length > 0 ? { ...preview, issues } : preview;
}

export class DocumentService {

    constructor(
        private readonly _source: IDocumentSource,
        private readonly _renderer: IPdfRenderer,
        private readonly _rasterize: (pdf: Buffer) => Promise<Buffer> = rasterizeFirstPage,
    ) {}

    /** The document's html — the preview shows exactly this. */
    public async html(request: IRenderRequest, options: { editable?: boolean } = {}): Promise<string> {
        const template = await this._template(request);
        return this._html(template, request, options.editable === true);
    }

    /**
     * The preview: the editable html plus page 1's stationery as a picture.
     * Unlike the pdf, stationery that cannot be read does not fail the
     * preview — the editor still has texts to check; the warning says why the
     * sheet is blank.
     */
    public async preview(request: IRenderRequest): Promise<IPreview> {
        const template = await this._template(request);
        const issues = templateIssues(template);
        const html = await this._html(template, request, true);
        try {
            const { first } = await this._stationery(template, request);
            if (!first) return withIssues({ html }, issues);
            const png = await this._rasterize(first);
            return withIssues({ html, letterhead: `data:image/png;base64,${png.toString("base64")}` }, issues);
        } catch (e) {
            return withIssues({ html, warning: `The letterhead could not be shown: ${e instanceof Error ? e.message : String(e)}` }, issues);
        }
    }

    /**
     * The finished pdf, stationery included. PDF/A, attachments and XMP come
     * last: the letterhead merge builds a new document, which would drop them.
     * Without them the bytes are what the letterhead step returned.
     */
    public async pdf(request: IRenderRequest, output: IPdfOutput = {}): Promise<Buffer> {
        const template = await this._template(request);
        const issues = templateIssues(template);
        if (issues.length > 0) {
            // Named by key and tenant — the same lookup that found the record finds it for the fix.
            const name = request.template.key !== undefined ? `"${request.template.key}"` : request.template.hid;
            console.warn(`[pdf] The template ${name} (tenant ${request.tenant ?? "default"}) has issues: ${issues.join("; ")}`);
        }
        const html = await this._html(template, request, false);
        const rendered = await this._renderer.render(html);
        const printed = await applyLetterhead(rendered, await this._stationery(template, request));
        return finishPdf(printed, output);
    }


    /** The template of the request, refused when a source it requires is missing. */
    private async _template(request: IRenderRequest): Promise<IPdfTemplate> {
        const template = await this._source.template(request.template, request.tenant);
        const missing = missingSources(template, request);
        if (missing.length > 0) {
            // Loudly: a document printed without the data it is about looks
            // finished and is wrong, which is worse than no document at all.
            throw new Error(`The template needs data it was not handed: ${missing.join(", ")}`);
        }
        return template;
    }


    private async _html(template: IPdfTemplate, request: IRenderRequest, editable: boolean): Promise<string> {
        return renderTemplate(template, {
            datePattern: await this._datePattern(template),
            data: request.data,
            scopes: request.scopes,
            currentUser: request.currentUser,
            tenant: request.tenant,
            overrides: request.overrides,
            editable,
            // Images must be inlined: the rendering browser has no herp
            // session, so it cannot fetch an asset by url.
            loadAsset: async (hid, preview) => {
                const asset = await this._source.asset(hid, preview, request.tenant);
                if (!asset) return undefined;
                return `data:${asset.contentType};base64,${asset.data.toString("base64")}`;
            },
        });
    }


    /**
     * The short date pattern of the template's language: what its translation sets as
     * `dateInputFormat`, so a document reads its dates like herp's screens do. A translation that
     * sets none, or cannot be read, gives herp's default rather than costing the document.
     */
    private async _datePattern(template: IPdfTemplate): Promise<string> {
        const language = (template.locale ?? DEFAULT_LOCALE).split("-")[0];
        try {
            return (await this._source.datePattern?.(language)) ?? DEFAULT_DATE_PATTERN;
        } catch {
            return DEFAULT_DATE_PATTERN;
        }
    }


    /**
     * The pages the document is printed on: the stationery RECORD of
     * `page.stationery`, read in the job's tenant — so tenants differ without
     * the template changing, and several templates share one paper. A
     * stationery page is an uploaded pdf, or one designed like any other
     * document and rendered here.
     */
    private async _stationery(template: IPdfTemplate, request: IRenderRequest): Promise<ILetterhead> {
        const key = template.page?.stationery;
        if (!key) return {};
        const stationery = await this._source.stationery(key, request.tenant);
        if (!stationery) throw new Error(`No active stationery "${key}" for this tenant`);
        const [first, following] = await Promise.all([
            this._stationeryPage(stationery.first, request),
            this._stationeryPage(stationery.following, request),
        ]);
        return { ...(first ? { first } : {}), ...(following ? { following } : {}) };
    }


    /** One stationery page: its uploaded pdf, else its designed document rendered. */
    private async _stationeryPage(page: IStationeryPage, request: IRenderRequest): Promise<Buffer | undefined> {
        if (page.asset) return this._stationeryAsset(page.asset, request.tenant);
        if (!page.document) return undefined;
        // The same renderer as a document: a stationery IS a template whose
        // page is the paper, and it reads the same data — a sender line today,
        // the tenant's company record once that exists.
        return this._renderer.render(await this._html(page.document, request, false));
    }


    /** Stationery that cannot be read is worth a failure, not a document
     *  silently printed on white paper — an offer without the company's
     *  letterhead is the kind of thing that leaves the house unnoticed. */
    private async _stationeryAsset(hid: string | undefined, tenant?: string): Promise<Buffer | undefined> {
        if (!hid) return undefined;
        const asset = await this._source.asset(hid, false, tenant);
        if (!asset) throw new Error(`The letterhead asset ${hid} could not be read`);
        return asset.data;
    }
}
