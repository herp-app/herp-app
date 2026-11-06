import type { CSSProperties, ReactElement, ReactNode } from "react";
import type {
    BlockFor,
    BlockNameOf,
    BlockRenderers,
    Bound,
    Fallback,
    IBindScope,
    IBlock,
    ICellPart,
    IFormatting,
    ISlotOverrides,
    IStyleToken,
} from "herp-blocks";
import type { IMailTemplate } from "./types.js";
import type { IMailAsset, IMailAttachment, IMailImage } from "./images.js";
import { Fragment } from "react";
import { Body, Button, Column, Container, Head, Html, Img, Preview, Row, render, toPlainText } from "react-email";
import { bind, bindInline, boundOrOverride, fallbacksOf, renderBlock, rowPrefix, rowsOf } from "herp-blocks";
import { MailImages } from "./images.js";
import { mmToPx, ptToPx } from "./units.js";

/**
 * @file The mail app's renderer of the shared block model (herp-blocks): a
 * template becomes one e-mail — subject, html and plain text, its images as
 * CID attachments. The preview is the same html with the images inlined.
 *
 * The html is what every client draws, Outlook's Word engine included: layout
 * tables and inline styles only (no flexbox, no stylesheet), lengths in px
 * (the template's mm and pt converted), a fixed-width table only Outlook reads
 * around the column, and the font on every cell that holds text — Windows
 * Outlook resets a nested table's text to the body's style instead of
 * inheriting it. Alignment travels as the cell's `align` attribute, which
 * moves images and tables too; an inline text-align would cancel that in
 * browser-based clients.
 *
 * The block renderers form one map typed by the registry's "mail" target: a
 * block that gains the target fails this file's compile until it is drawn
 * here, and what an e-mail cannot read (className, rowClass) is not there to
 * read.
 */

export interface IMailRenderOptions {
    /** The record the workflow fetched (scope `record`). */
    data?: unknown;
    /** Further named sources the workflow hands in. */
    scopes?: Record<string, unknown>;
    currentUser?: unknown;
    tenant?: unknown;
    /** Edited slot texts, keyed by slot key. */
    overrides?: ISlotOverrides;
    /** Asset hid → bytes and mime type, png, jpeg or gif only (herp's previews are WebP — the loader converts them). */
    loadAsset?: (hid: string, preview: boolean) => Promise<IMailAsset | undefined>;
    /** The preview: images inline as data URIs, slots marked editable. */
    preview?: boolean;
}

export interface IRenderedMail {
    subject: string;
    html: string;
    /** The plain-text part: the same mail without markup, the preheader left out. */
    text: string;
    /** The images the html references as `cid:` — none in the preview. */
    attachments: IMailAttachment[];
}

/** The column width when the template names none. */
const DEFAULT_WIDTH = 600;
/** Room below a block unless its style token says otherwise (the PDF's 4mm). */
const BLOCK_SPACING_MM = 4;
/** Gap between columns (the PDF's 6mm). */
const COLUMN_GAP_MM = 6;
const FONT = "Helvetica, Arial, sans-serif";

/** The text style every cell that holds text repeats. */
const TEXT: CSSProperties = { color: "#111111", fontFamily: FONT, fontSize: "14px", lineHeight: "1.4" };
const BODY: CSSProperties = { backgroundColor: "#ffffff", ...TEXT };
const TH: CSSProperties = { fontWeight: 600, borderBottom: "2px solid #111111", padding: "6px 8px" };
const TD: CSSProperties = { padding: "8px", borderBottom: "1px solid #dddddd", verticalAlign: "top" };
const TOTALS_TD: CSSProperties = { padding: "4px 8px" };
const STRONG: CSSProperties = { fontWeight: 600, borderTop: "1px solid #111111" };
/** Button re-parses its padding into px longhands (from px, em, rem or %) for every client; mm or pt pad nothing. */
const BUTTON: CSSProperties = { backgroundColor: "#111111", color: "#ffffff", fontWeight: 600, padding: "12px 20px", borderRadius: "4px" };

/** Stand-ins for Outlook's fixed-width table; the comments go in after rendering, React cannot write them. */
const MSO_OPEN_MARK = "<div data-mso=\"open\"></div>";
const MSO_CLOSE_MARK = "<div data-mso=\"close\"></div>";
const MSO_CLOSE = "<!--[if mso]></td></tr></table><![endif]-->";

/** Outlook 2007–2016 ignore max-width: a fixed-width table only they read holds the column. */
function msoOpen(width: number): string {
    return `<!--[if mso]><table role="presentation" align="center" width="${width}" border="0" cellpadding="0" cellspacing="0"><tr><td><![endif]-->`;
}

const SAFE_LINK = /^(https?:|mailto:|tel:)/i;

/** A link a mail may carry: http(s), mailto, tel. Anything else (javascript:, a relative path) is no link. */
export function safeHref(value: string): string | undefined {
    const href = value.trim();
    return SAFE_LINK.test(href) ? href : undefined;
}

/** One line for a header: every kind of line break (CR, LF, VT, FF, NEL, U+2028, U+2029) folds into a space. */
function oneLine(value: string): string {
    return value
        .split(/[\n\v\f\r\u0085\u2028\u2029]+/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join(" ");
}

/** Text with its line breaks: a description typed over three lines prints over three lines. */
function lines(value: string): ReactNode {
    return value.split(/\r?\n/).map((line, index) => <Fragment key={index}>{index > 0 ? <br /> : null}{line}</Fragment>);
}

function keyed(nodes: ReactNode[]): ReactNode {
    return nodes.map((node, index) => <Fragment key={index}>{node}</Fragment>);
}

function percent(width: number | undefined, total: number): string {
    return `${(((width ?? 1) / total) * 100).toFixed(2)}%`;
}

/** A size in mm as px, when there is one. */
function px(mm: number | undefined): number | undefined {
    return mm === undefined || !Number.isFinite(mm) ? undefined : mmToPx(mm);
}

/**
 * An image's size as px attributes (what Outlook reads) and as inline CSS
 * (Apple Mail ignores the attributes on a cid: image). With `fit`, width and
 * height are a box the picture fits into, as the PDF's cell images do; whoever
 * cannot know the picture's own size keeps its proportions by the width alone.
 */
function imageSize(image: IMailImage, width: number | undefined, height: number | undefined, fit: boolean): { width?: number; height?: number; style: CSSProperties } {
    const box = { width: px(width), height: px(height) };
    const size = fit && box.width !== undefined && box.height !== undefined
        ? fitted(image, box.width, box.height)
        : box;
    return {
        ...size,
        style: {
            ...(size.width !== undefined ? { width: `${size.width}px` } : {}),
            ...(size.height !== undefined ? { height: `${size.height}px` } : {}),
        },
    };
}

function fitted(image: IMailImage, width: number, height: number): { width?: number; height?: number } {
    if (!image.width || !image.height) return { width };
    const scale = Math.min(width / image.width, height / image.height);
    return { width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
}

/** A style token's text: font, size, weight, slant and colour. */
function fontStyle(token: IStyleToken | undefined): CSSProperties {
    if (!token) return {};
    return {
        ...(token.font ? { fontFamily: `${token.font}, ${FONT}` } : {}),
        ...(token.size !== undefined ? { fontSize: `${ptToPx(token.size)}px` } : {}),
        ...(token.bold ? { fontWeight: 600 } : {}),
        ...(token.italic ? { fontStyle: "italic" } : {}),
        ...(token.color ? { color: token.color } : {}),
    };
}

/** A style token as the inline style of a block's cell (or a button): its text and its fill. */
function textStyle(token: IStyleToken | undefined): CSSProperties {
    return { ...fontStyle(token), ...(token?.background ? { backgroundColor: token.background } : {}) };
}

/** The plain-text part: tables of data (positions, totals) aligned as tables, a header as written (not
 *  shouted), a cell wrapped at 40 characters so a long description does not push the prices away. */
function plainText(html: string): string {
    return toPlainText(html, {
        selectors: [{
            selector: "[data-text-format=\"dataTable\"]",
            format: "dataTable",
            options: { uppercaseHeaderCells: false, maxColumnWidth: 40 },
        }],
    });
}

interface IFrameProps {
    style: CSSProperties;
    /** Places the cell's text, images and tables: browsers read it as -webkit-<align>, which moves block
     *  children too, and Outlook honours it. The cell's style must not carry text-align, or it cancels this. */
    align?: "left" | "center" | "right";
    height?: number;
    /** px below the cell, outside its fill. */
    room?: number;
    /** Left out of the plain-text part (a spacer's filler). */
    skipInText?: boolean;
    children?: ReactNode;
}

/** An empty row of a fixed height: a tiny font and a matching line height, because Outlook ignores a div's height. */
function gap(height: number): CSSProperties {
    return { height: `${height}px`, lineHeight: `${height}px`, fontSize: "1px" };
}

/** One block's frame: a full-width table whose cell carries the block's style, and a row below it for the room. */
function Frame(props: IFrameProps): ReactElement {
    return (
        <table width="100%" border={0} cellPadding="0" cellSpacing="0" role="presentation">
            <tbody>
                <tr>
                    <td align={props.align} height={props.height} style={props.style} data-skip-in-text={props.skipInText}>
                        {props.children}
                    </td>
                </tr>
                {props.room ? (
                    <tr>
                        <td height={props.room} style={gap(props.room)} data-skip-in-text={true}>{" "}</td>
                    </tr>
                ) : null}
            </tbody>
        </table>
    );
}

type MailBlock<N extends BlockNameOf<"mail">> = BlockFor<"mail", N>;

/** What marks a slot in the preview, so the editing widget can find it; nothing in a sent mail. */
interface ISlotProps {
    "data-slot"?: string;
    contentEditable?: boolean;
    suppressContentEditableWarning?: boolean;
}


class MailRenderer {

    private readonly _styles: Record<string, IStyleToken>;

    private readonly _overrides: ISlotOverrides;

    private readonly _formatting: IFormatting;

    private readonly _images: MailImages;

    /** The text style the cells repeat: the defaults, and inside a columns block that block's token. */
    private _base: CSSProperties = TEXT;

    private readonly _renderers = {
        text: (block, scope) => this._text(block, scope),
        address: (block, scope) => this._address(block, scope),
        table: (block, scope) => this._table(block, scope),
        totals: (block, scope) => this._totals(block, scope),
        image: (block, scope) => this._image(block, scope),
        spacer: (block) => this._spacer(block),
        columns: (block, scope) => this._columns(block, scope),
        button: (block, scope) => this._button(block, scope),
    } satisfies BlockRenderers<"mail", [IBindScope], ReactNode | Promise<ReactNode>>;

    constructor(private readonly _template: IMailTemplate, private readonly _options: IMailRenderOptions) {
        this._styles = _template.styles ?? {};
        this._overrides = _options.overrides ?? {};
        this._formatting = { locale: _template.locale ?? "de-DE", currency: _template.currency ?? "EUR" };
        this._images = new MailImages(_options.loadAsset, _options.preview === true);
    }

    public async render(): Promise<IRenderedMail> {
        const scope: IBindScope = {
            scopes: this._options.scopes,
            record: this._options.data,
            currentUser: this._options.currentUser,
            tenant: this._options.tenant,
        };
        const blocks: ReactNode[] = [];
        for (const block of this._template.blocks ?? []) {
            blocks.push(await this._block(block, scope));
        }
        const subject = oneLine(bindInline(this._template.subject, scope, undefined, this._formatting));
        const preheader = oneLine(bindInline(this._template.preheader, scope, undefined, this._formatting));
        const width = this._template.width ?? DEFAULT_WIDTH;
        const rendered = await render(
            <Html lang={this._formatting.locale}>
                <Head>
                    <title>{subject}</title>
                </Head>
                <Body lang={this._formatting.locale} style={BODY}>
                    {preheader ? <Preview useTitleTag={false}>{preheader}</Preview> : null}
                    <div data-mso="open" />
                    <Container style={{ maxWidth: `${width}px` }}>{keyed(blocks)}</Container>
                    <div data-mso="close" />
                </Body>
            </Html>,
        );
        // React escapes every `<` of the data, so the marks can only be the ones written above.
        const html = rendered.replace(MSO_OPEN_MARK, msoOpen(width)).replace(MSO_CLOSE_MARK, MSO_CLOSE);
        return { subject, html, text: plainText(html), attachments: this._images.attachments };
    }


    /** One block through its renderer; a block type an e-mail does not draw throws (see renderBlock). */
    private async _block(block: IBlock, scope: IBindScope): Promise<ReactNode> {
        return renderBlock("mail", this._renderers, block, scope);
    }


    private _token(name: string | undefined): IStyleToken | undefined {
        return name !== undefined && Object.hasOwn(this._styles, name) ? this._styles[name] : undefined;
    }


    /** The room below a block, in px. */
    private _room(token: IStyleToken | undefined, spacing = BLOCK_SPACING_MM): number {
        return mmToPx(token?.spacing ?? spacing);
    }


    /** A block's frame, painted by its style token. */
    private _frame(styleName: string | undefined, children: ReactNode, frame: Partial<IFrameProps> & { spacing?: number } = {}): ReactElement {
        const token = this._token(styleName);
        return (
            <Frame
                style={{ ...this._base, ...textStyle(token), ...frame.style }}
                align={frame.align ?? token?.align}
                height={frame.height}
                room={this._room(token, frame.spacing)}
                skipInText={frame.skipInText}
            >
                {children}
            </Frame>
        );
    }


    /** The text of a cell nested in a block's frame (a position, a total): the base and the block's token. */
    private _cellText(styleName: string | undefined): CSSProperties {
        return { ...this._base, ...fontStyle(this._token(styleName)) };
    }


    private _slot(key: string | undefined): ISlotProps {
        if (!key || this._options.preview !== true) return {};
        return { "data-slot": key, contentEditable: true, suppressContentEditableWarning: true };
    }


    private _text(block: MailBlock<"text">, scope: IBindScope): ReactNode {
        const { text: value, slotKey: key } = boundOrOverride(block.value, block.slot, scope, this._overrides, block.format, this._formatting);
        return this._frame(block.style, <div {...this._slot(key)}>{lines(value)}</div>);
    }


    private _address(block: MailBlock<"address">, scope: IBindScope): ReactNode {
        const bound = (block.lines ?? [])
            .map((line) => bindInline(line, scope, undefined, this._formatting))
            // An absent company line must not leave a gap.
            .filter((line) => line.trim().length > 0);
        return this._frame(block.style, lines(bound.join("\n")));
    }


    private async _table(block: MailBlock<"table">, scope: IBindScope): Promise<ReactNode> {
        const columns = block.columns ?? [];
        const total = columns.reduce((sum, column) => sum + (column.width ?? 1), 0);
        const text = this._cellText(block.style);
        const header = block.headerRepeat === false ? null : (
            <thead>
                <tr>
                    {columns.map((column, index) => (
                        <th key={index} align={column.align ?? "left"} style={{ ...text, ...TH, width: percent(column.width, total), textAlign: column.align ?? "left" }}>
                            {lines(bind(column.label, scope))}
                        </th>
                    ))}
                </tr>
            </thead>
        );

        const rows: ReactNode[] = [];
        for (const [index, item] of rowsOf(block.repeat, scope).entries()) {
            const rowScope: IBindScope = { ...scope, item, index, slotPrefix: rowPrefix(item, index) };
            const cells: ReactNode[] = [];
            for (const column of columns) {
                const parts: ReactNode[] = [];
                for (const part of column.cell ?? []) parts.push(await this._cellPart(part, rowScope));
                cells.push(
                    <td align={column.align ?? "left"} valign="top" width={percent(column.width, total)} style={{ ...text, ...TD, textAlign: column.align ?? "left" }}>
                        {keyed(parts)}
                    </td>,
                );
            }
            rows.push(<tr>{keyed(cells)}</tr>);
        }

        return this._frame(block.style, (
            <table width="100%" border={0} cellPadding="0" cellSpacing="0" data-text-format="dataTable" style={{ borderCollapse: "collapse" }}>
                {header}
                <tbody>{keyed(rows)}</tbody>
            </table>
        ));
    }


    private async _cellPart(part: ICellPart, scope: IBindScope): Promise<ReactNode> {
        if ("image" in part) {
            const image = await this._firstImage(part.image, part.fallback, part.preview === true, scope);
            if (!image) return null;
            const size = imageSize(image, part.width, part.height, true);
            return <Img src={image.src} width={size.width} height={size.height} style={{ ...size.style, marginTop: "8px" }} />;
        }
        const { text: value, slotKey: key } = boundOrOverride(
            part.text, part.slot, scope, this._overrides, part.format, this._formatting, part.fallback, part.labels,
        );
        // An edited slot stays even when emptied — the editor must be able to type into it again.
        if (value.trim().length === 0 && !(key && this._options.preview)) return null;
        const style: CSSProperties = { ...(part.bold ? { fontWeight: 600 } : {}), ...(part.italic ? { fontStyle: "italic" } : {}) };
        return <div style={style} {...this._slot(key)}>{lines(value)}</div>;
    }


    /** The first of `asset` and its fallbacks that names an image a mail can show. */
    private async _firstImage(asset: Bound, fallback: Fallback | undefined, preview: boolean, scope: IBindScope): Promise<IMailImage | undefined> {
        for (const candidate of [asset, ...fallbacksOf(fallback)]) {
            const hid = bind(candidate, scope);
            if (hid.length === 0) continue;
            const image = await this._images.image(hid, preview);
            if (image) return image;
        }
        return undefined;
    }


    private _totals(block: MailBlock<"totals">, scope: IBindScope): ReactNode {
        const text = this._cellText(block.style);
        const rows = (block.rows ?? []).flatMap((row) => {
            // A repeated row is one row per entry — the tax lines, one per rate.
            const scopes: IBindScope[] = row.repeat === undefined
                ? [scope]
                : rowsOf(row.repeat, scope).map((item, index) => ({ ...scope, item, index }));
            return scopes.map((rowScope) => {
                const cell: CSSProperties = { ...text, ...TOTALS_TD, ...(row.strong ? STRONG : {}) };
                return (
                    <tr>
                        <td style={cell}>{lines(bindInline(row.label, rowScope, undefined, this._formatting))}</td>
                        <td align="right" style={{ ...cell, textAlign: "right" }}>{lines(bindInline(row.value, rowScope, row.format, this._formatting))}</td>
                    </tr>
                );
            });
        });
        // Always at the right, as in the PDF: the frame's align attribute moves the table.
        return this._frame(block.style, (
            <table border={0} cellPadding="0" cellSpacing="0" data-text-format="dataTable" style={{ borderCollapse: "collapse" }}>
                <tbody>{keyed(rows)}</tbody>
            </table>
        ), { align: "right" });
    }


    private async _image(block: MailBlock<"image">, scope: IBindScope): Promise<ReactNode> {
        // A missing image leaves the mail intact: a logo that failed to load must not cost the message.
        const image = await this._firstImage(block.asset, block.fallback, block.preview === true, scope);
        if (!image) return null;
        // Stretched to width and height like the PDF's image block; only cell images fit into their box.
        const size = imageSize(image, block.width, block.height, false);
        return this._frame(block.style, <Img src={image.src} width={size.width} height={size.height} style={size.style} />);
    }


    private _spacer(block: MailBlock<"spacer">): ReactNode {
        // A height on the cell plus a tiny font and a line height to match: Outlook ignores a div's height.
        const height = px(block.height) ?? 0;
        return this._frame(block.style, " ", { spacing: 0, height, skipInText: true, style: gap(height) });
    }


    private async _columns(block: MailBlock<"columns">, scope: IBindScope): Promise<ReactNode> {
        const columns = block.columns ?? [];
        const total = columns.reduce((sum, column) => sum + (column.width ?? 1), 0);
        // The columns block's token reaches the blocks inside, as a PDF's css inherits it.
        const outer = this._base;
        this._base = { ...outer, ...fontStyle(this._token(block.style)) };
        try {
            const cells: ReactNode[] = [];
            for (const [index, column] of columns.entries()) {
                const inner: ReactNode[] = [];
                for (const child of column.blocks ?? []) inner.push(await this._block(child, scope));
                const gutter = index < columns.length - 1 ? { paddingRight: `${mmToPx(COLUMN_GAP_MM)}px` } : {};
                cells.push(
                    <Column width={percent(column.width, total)} valign="top" style={{ verticalAlign: "top", ...gutter }}>
                        {keyed(inner)}
                    </Column>,
                );
            }
            return this._frame(block.style, <Row>{keyed(cells)}</Row>);
        } finally {
            this._base = outer;
        }
    }


    private _button(block: MailBlock<"button">, scope: IBindScope): ReactNode {
        const href = safeHref(bind(block.href, scope));
        const label = oneLine(bind(block.label, scope));
        // A button that leads nowhere is worse than none: it is left out, like a missing image.
        if (!href || label.length === 0) return null;
        const token = this._token(block.style);
        // The token paints the button itself, not the row it sits in.
        const face: CSSProperties = { fontFamily: this._base.fontFamily, fontSize: this._base.fontSize, ...BUTTON, ...textStyle(token) };
        return (
            <Frame style={{}} align={token?.align} room={this._room(token)}>
                <Button href={href} style={face}>{label}</Button>
            </Frame>
        );
    }
}


/** Render a template to an e-mail (sending and preview use the same call). */
export function renderMail(template: IMailTemplate, options: IMailRenderOptions = {}): Promise<IRenderedMail> {
    return new MailRenderer(template, options).render();
}
