import type {
    BlockRenderers,
    Bound,
    Fallback,
    IAddressBlock,
    IBindScope,
    ICellImage,
    ICellPart,
    IAnyBlock,
    IBlock,
    IColumnsBlock,
    IFormatting,
    IImageBlock,
    IQrCodeBlock,
    ISlotOverrides,
    ISpacerBlock,
    IStyleToken,
    ITableBlock,
    ITextBlock,
    ITotalsBlock,
} from "herp-blocks";
import type { IPageSetup, IPdfTemplate } from "./types.js";
import { bind, bindInline, boundOrOverride, fallbacksOf, renderBlock, rowPrefix, rowsOf } from "herp-blocks";
import QRCode from "qrcode";
import { pdfDocument } from "./documentType.js";
import { pageSizeCss } from "./pageSize.js";

/**
 * @file The PDF app's renderer of the shared block model (herp-blocks): renders
 * a template to ONE html document — the same html the preview shows and Chrome
 * prints, so what an editor sees is what the pdf contains.
 *
 * Pagination is left to the browser on purpose: a positions table that grows
 * past the page, a repeated table header and a totals block that follows the
 * table are exactly what flow layout does well, and what coordinate-based
 * engines make hard.
 *
 * The block renderers form one map typed by the app's document type
 * (documentType.ts): a block listed there fails this file's compile until it
 * is drawn here.
 */

export interface IRenderOptions {
    /** The record the workflow fetched (scope `record`). */
    data?: unknown;
    /** Further named sources the workflow hands in, e.g. `{ totals: … }`. */
    scopes?: Record<string, unknown>;
    currentUser?: unknown;
    tenant?: unknown;
    /** Edited slot texts, keyed by slot key. */
    overrides?: ISlotOverrides;
    /** Asset hid → data URI. Images have to be inlined: the rendering browser
     *  has no herp session, so it cannot fetch an asset by url. */
    loadAsset?: (hid: string, preview: boolean) => Promise<string | undefined>;
    /** Marks slots in the html so the preview widget can edit them in place.
     *  Off for the pdf: `contenteditable` has no business in a document. */
    editable?: boolean;
    /** date-fns pattern of a short date (format `date`), the translation's `dateInputFormat`.
     *  Missing: the short date of the template's locale. */
    datePattern?: string;
}

const DEFAULT_MARGIN: [number, number, number, number] = [20, 20, 20, 20];

/** The locale of a template that names none. */
export const DEFAULT_LOCALE = "de-DE";

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

/** Text as html: escaped, and newlines kept as line breaks. A description
 *  typed over three lines has to print over three lines. */
function text(value: string): string {
    return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

function styleDeclaration(token: IStyleToken | undefined): string {
    if (!token) return "";
    const parts: string[] = [];
    if (token.font) parts.push(`font-family:${token.font}`);
    if (token.size !== undefined) parts.push(`font-size:${token.size}pt`);
    if (token.bold) parts.push("font-weight:600");
    if (token.italic) parts.push("font-style:italic");
    if (token.color) parts.push(`color:${token.color}`);
    if (token.background) parts.push(`background-color:${token.background}`);
    if (token.align) parts.push(`text-align:${token.align}`);
    if (token.spacing !== undefined) parts.push(`margin-bottom:${token.spacing}mm`);
    return parts.join(";");
}

/** The class/style attributes of a block; `own` is a declaration of the block itself (a spacer's height), first in the one style attribute. */
function attributes(block: IBlock, styles: Record<string, IStyleToken>, own = ""): string {
    const classes = ["block", `block-${block.type}`];
    if (block.className) classes.push(block.className);
    const declaration = [own, styleDeclaration(block.style ? styles[block.style] : undefined)]
        .filter((part) => part.length > 0)
        .join(";");
    return ` class="${escapeHtml(classes.join(" "))}"${declaration ? ` style="${escapeHtml(declaration)}"` : ""}`;
}

/** A value as a css class token: letters, digits, dash, underscore — nothing a
 *  data value could use to break out of the attribute. */
function cssToken(value: string): string {
    return value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/** Edge length of a QR code that names no size, in mm. */
const DEFAULT_QR_SIZE_MM = 30;

/** The inline size of an image in mm. */
function sizeStyle(width: number | undefined, height: number | undefined): string {
    const size = [
        width !== undefined ? `width:${width}mm` : "",
        height !== undefined ? `height:${height}mm` : "",
    ].filter((part) => part.length > 0).join(";");
    return size ? ` style="${size}"` : "";
}

/** A slot marker the preview can pick up; invisible in the pdf. */
function slotAttributes(key: string | undefined, editable: boolean): string {
    if (!key) return "";
    return ` data-slot="${escapeHtml(key)}"${editable ? ` contenteditable="true"` : ""}`;
}


class Renderer {

    private readonly _styles: Record<string, IStyleToken>;

    private readonly _overrides: ISlotOverrides;

    private readonly _formatting: IFormatting;

    private readonly _renderers = {
        text: (block, scope) => this._text(block, scope),
        address: (block, scope) => this._address(block, scope),
        table: (block, scope) => this._table(block, scope),
        totals: (block, scope) => this._totals(block, scope),
        image: (block, scope) => this._image(block, scope),
        qrCode: (block, scope) => this._qrCode(block, scope),
        spacer: (block) => this._spacer(block),
        columns: (block, scope) => this._columns(block, scope),
    } satisfies BlockRenderers<typeof pdfDocument, [IBindScope], string | Promise<string>>;

    constructor(private readonly _template: IPdfTemplate, private readonly _options: IRenderOptions) {
        this._styles = _template.styles ?? {};
        this._overrides = _options.overrides ?? {};
        this._formatting = {
            locale: _template.locale ?? DEFAULT_LOCALE,
            currency: _template.currency ?? "EUR",
            ...(_options.datePattern ? { datePattern: _options.datePattern } : {}),
        };
    }

    public async render(): Promise<string> {
        const scope: IBindScope = {
            scopes: this._options.scopes,
            record: this._options.data,
            currentUser: this._options.currentUser,
            tenant: this._options.tenant,
        };
        const blocks: string[] = [];
        for (const block of this._template.blocks ?? []) {
            blocks.push(await this._block(block, scope));
        }
        return this._document(blocks.join("\n"));
    }


    private _document(body: string): string {
        const page = this._template.page ?? {};
        const [top, right, bottom, left] = page.margin ?? DEFAULT_MARGIN;
        const footerRules = this._footerRules(page.footer);

        return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
@page {
    size: ${pageSizeCss(page.size)};
    margin: ${top}mm ${right}mm ${bottom}mm ${left}mm;
${footerRules}
}
${page.firstPage?.marginTop !== undefined ? `@page :first { margin-top: ${page.firstPage.marginTop}mm; }` : ""}
html, body { margin: 0; padding: 0; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 9pt; color: #111; }
.block { margin: 0 0 4mm 0; }
.block-spacer { margin: 0; }
table.positions { width: 100%; border-collapse: collapse; }
table.positions th { text-align: left; font-weight: 600; border-bottom: 0.6mm solid #111; padding: 1.5mm 2mm; }
table.positions td { padding: 2mm; border-bottom: 0.2mm solid #ddd; vertical-align: top; }
/* Rows stay whole and the header repeats — the two things a positions table
   over several pages must do. */
table.positions tr { break-inside: avoid; }
table.positions thead { display: table-header-group; }
table.positions img.cell-image { display: block; margin-top: 2mm; object-fit: contain; }
table.totals { margin-left: auto; border-collapse: collapse; }
table.totals td { padding: 1mm 2mm; }
table.totals tr.strong td { font-weight: 600; border-top: 0.2mm solid #111; }
.columns { display: flex; gap: 6mm; }
.columns > div { flex: 1; }
.address { line-height: 1.4; }
${this._template.css ?? ""}
</style>
</head>
<body>
${body}
</body>
</html>`;
    }


    /**
     * The footer as @page margin boxes. Margin boxes sit OUTSIDE the page's
     * content area, so a footer never takes room from — or spills into a page
     * of — the document itself; they do not inherit the body's font, so it is
     * set here.
     */
    private _footerRules(footer: IPageSetup["footer"]): string {
        if (footer === undefined) return "";
        const parts = typeof footer === "string" ? [{ text: footer, align: "center" as const }] : footer;
        return parts.map((part) => {
            const bound = bind(part.text, { record: this._options.data });
            // Literal pieces are css strings; the page counters and line
            // breaks are spliced in between them.
            const content = `"${bound
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\r?\n/g, "\\A ")
                .replace(/\{\{\s*page\s*\}\}/g, '" counter(page) "')
                .replace(/\{\{\s*pages\s*\}\}/g, '" counter(pages) "')}"`;
            const align = part.align ?? "center";
            return `    @bottom-${align} { content: ${content}; white-space: pre-wrap; text-align: ${align}; `
                + `vertical-align: top; font-family: Helvetica, Arial, sans-serif; font-size: ${part.size ?? 8}pt; color: #222; }`;
        }).join("\n");
    }


    /** One block through its renderer; a block type the PDF does not render throws (see renderBlock). */
    private async _block(block: IAnyBlock, scope: IBindScope): Promise<string> {
        return renderBlock(pdfDocument, this._renderers, block, scope);
    }


    private _text(block: ITextBlock, scope: IBindScope): string {
        const { text: value, slotKey: key } = boundOrOverride(block.value, block.slot, scope, this._overrides, block.format, this._formatting);
        return `<div${attributes(block, this._styles)}${slotAttributes(key, this._options.editable === true)}>${text(value)}</div>`;
    }


    private _address(block: IAddressBlock, scope: IBindScope): string {
        const lines = (block.lines ?? [])
            .map((line) => bindInline(line, scope, undefined, this._formatting))
            // An absent company line must not leave a gap in the window.
            .filter((line) => line.trim().length > 0)
            .map((line) => text(line));
        return `<div${attributes(block, this._styles)}><div class="address">${lines.join("<br>")}</div></div>`;
    }


    private async _table(block: ITableBlock, scope: IBindScope): Promise<string> {
        const columns = block.columns ?? [];
        const totalWidth = columns.reduce((sum, column) => sum + (column.width ?? 1), 0);
        const head = columns
            .map((column) => {
                const width = ((column.width ?? 1) / totalWidth) * 100;
                return `<th style="width:${width.toFixed(2)}%;text-align:${column.align ?? "left"}">`
                    + `${text(bind(column.label, scope))}</th>`;
            })
            .join("");

        const rows: string[] = [];
        for (const [index, item] of rowsOf(block.repeat, scope).entries()) {
            const rowScope: IBindScope = { ...scope, item, index, slotPrefix: rowPrefix(item, index) };
            const cells: string[] = [];
            for (const column of columns) {
                const parts: string[] = [];
                for (const part of column.cell ?? []) parts.push(await this._cellPart(part, rowScope));
                cells.push(`<td style="text-align:${column.align ?? "left"}">${parts.join("")}</td>`);
            }
            const rowClass = block.rowClass ? cssToken(bind(block.rowClass, rowScope)) : "";
            rows.push(`<tr${rowClass ? ` class="row-${rowClass}"` : ""}>${cells.join("")}</tr>`);
        }

        const header = block.headerRepeat === false
            ? ""
            : `<thead><tr>${head}</tr></thead>`;
        return `<div${attributes(block, this._styles)}><table class="positions">${header}<tbody>${rows.join("")}</tbody></table></div>`;
    }


    private async _cellPart(part: ICellPart, scope: IBindScope): Promise<string> {
        if ("image" in part) return this._cellImage(part, scope);
        const { text: value, slotKey: key } = boundOrOverride(
            part.text, part.slot, scope, this._overrides, part.format, this._formatting, part.fallback, part.labels,
        );
        // An edited slot stays even when emptied — the editor must be able to type into it again.
        if (value.trim().length === 0 && !(key && this._options.editable)) return "";
        const weight = part.bold ? "font-weight:600;" : "";
        const style = part.italic ? `${weight}font-style:italic` : weight;
        return `<div${part.className ? ` class="${escapeHtml(part.className)}"` : ""}${style ? ` style="${style}"` : ""}`
            + `${slotAttributes(key, this._options.editable === true)}>${text(value)}</div>`;
    }


    private async _cellImage(part: ICellImage, scope: IBindScope): Promise<string> {
        const source = await this._firstImage(part.image, part.fallback, part.preview === true, scope);
        if (!source) return "";
        return `<img class="cell-image" src="${escapeHtml(source)}"${sizeStyle(part.width, part.height)}>`;
    }


    /**
     * The first of `asset` and its fallbacks that names a READABLE image: an
     * asset that cannot be read counts as absent, so the next alternative
     * gets its turn instead of the picture going missing.
     */
    private async _firstImage(asset: Bound, fallback: Fallback | undefined, preview: boolean, scope: IBindScope): Promise<string | undefined> {
        for (const candidate of [asset, ...fallbacksOf(fallback)]) {
            const hid = bind(candidate, scope);
            if (hid.length === 0) continue;
            const source = await this._options.loadAsset?.(hid, preview);
            if (source) return source;
        }
        return undefined;
    }


    private _totals(block: ITotalsBlock, scope: IBindScope): string {
        const rows = (block.rows ?? []).flatMap((row) => {
            // A repeated row is one row per entry — the tax lines, one per rate.
            const scopes: IBindScope[] = row.repeat === undefined
                ? [scope]
                : rowsOf(row.repeat, scope).map((item, index) => ({ ...scope, item, index }));
            return scopes.map((rowScope) => {
                const label = text(bindInline(row.label, rowScope, undefined, this._formatting));
                const value = text(bindInline(row.value, rowScope, row.format, this._formatting));
                return `<tr${row.strong ? ` class="strong"` : ""}><td>${label}</td>`
                    + `<td style="text-align:right">${value}</td></tr>`;
            });
        }).join("");
        return `<div${attributes(block, this._styles)}><table class="totals">${rows}</table></div>`;
    }


    private async _image(block: IImageBlock, scope: IBindScope): Promise<string> {
        // A missing image leaves the document intact: a logo that failed to
        // load must not cost the whole offer.
        const source = await this._firstImage(block.asset, block.fallback, block.preview === true, scope);
        if (!source) return "";
        return `<div${attributes(block, this._styles)}>`
            + `<img src="${escapeHtml(source)}"${sizeStyle(block.width, block.height)}></div>`;
    }


    private async _qrCode(block: IQrCodeBlock, scope: IBindScope): Promise<string> {
        // Nothing to encode draws nothing: an empty code would scan as an empty text.
        const value = bind(block.value, scope).trim();
        if (!value) return "";
        // Inline svg stays sharp at every print size. No quiet zone of its own: the block's
        // style gives the room around it.
        const svg = await QRCode.toString(value, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
        const size = block.size ?? DEFAULT_QR_SIZE_MM;
        return `<div${attributes(block, this._styles)}>`
            // inline-block, so the alignment of the block's style places the code.
            + `<div style="display:inline-block;width:${size}mm;height:${size}mm">${svg.replace("<svg ", '<svg style="display:block;width:100%;height:100%" ')}</div></div>`;
    }


    private _spacer(block: ISpacerBlock): string {
        return `<div${attributes(block, this._styles, `height:${block.height}mm`)}></div>`;
    }


    private async _columns(block: IColumnsBlock, scope: IBindScope): Promise<string> {
        const columns: string[] = [];
        for (const column of block.columns ?? []) {
            const inner: string[] = [];
            for (const child of column.blocks ?? []) inner.push(await this._block(child, scope));
            const flex = column.width !== undefined ? ` style="flex:${column.width}"` : "";
            columns.push(`<div${flex}>${inner.join("")}</div>`);
        }
        return `<div${attributes(block, this._styles)}><div class="columns">${columns.join("")}</div></div>`;
    }
}


/** Render a template to html (preview and pdf use the same call). */
export function renderTemplate(template: IPdfTemplate, options: IRenderOptions = {}): Promise<string> {
    return new Renderer(template, options).render();
}
