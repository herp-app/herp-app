import type { ValueFormat } from "./format.js";

/**
 * @file The shared block model: a document as JSON, never as stored HTML — one
 * model for every target (PDF, e-mail, website), one designer over it, one
 * renderer per target in the app that owns the target.
 *
 * Two reasons it is JSON. The designer needs a structure it can round-trip —
 * stored HTML cannot be read back into blocks once a hand has touched it. And
 * bindings, editable slots and repetition have to be declared, so the picker
 * can offer the right context keys and a renderer can tell data from markup.
 *
 * The blocks say nothing about how they are drawn. What only one target knows
 * — a PDF's page setup and stationery, an e-mail's subject — lives in that
 * target's document type, which extends {@link IBlockDocument}. `className` is
 * the explicitly HTML-only escape hatch. Sizes are in mm, the unit of the first
 * target (PDF); other renderers convert.
 *
 * How a block's properties read in a designer is the registry's business
 * (`blockTypes/`): one descriptor per interface here, checked against it by
 * the compiler. Which blocks a renderer draws says its document type
 * (documentType.ts). An app adds blocks of its own the same way: an interface,
 * a descriptor, and an entry in its document type.
 */

/** A value that may carry `{{…}}` expressions against the data context. */
export type Bound = string;

export type { ValueFormat };

/** One piece of an inline text: literal or bound, optionally formatted —
 *  "Angebot vom: " followed by a date printed as a date. */
export interface ITextPart {
    text: Bound;
    format?: ValueFormat;
}

/**
 * Inline text: a bound string, or parts joined into one line. When every
 * BOUND part comes out empty the whole line is empty — a label without its
 * value ("Kundennummer: ") is noise on a document.
 */
export type Inline = Bound | ITextPart[];

/** Named style tokens; blocks reference them by name. */
export interface IStyleToken {
    font?: string;
    /** pt */
    size?: number;
    bold?: boolean;
    italic?: boolean;
    color?: string;
    /** Fill behind the block — a button's face in an e-mail. */
    background?: string;
    align?: "left" | "center" | "right";
    /** mm below the block. */
    spacing?: number;
}

export interface IBlockBase {
    /** Style token name. */
    style?: string;
    /** HTML renderers only. */
    className?: string;
}

/** One or more alternatives, tried in order — the first that is not empty wins. */
export type Fallback = Bound | Bound[];

/** A run of text inside a cell — the mixed "bold title, plain description". */
export interface ITextRun {
    text: Bound;
    /** Printed when `text` comes out empty — "the variant's title, else the
     *  product's". A choice between values, never a computation. */
    fallback?: Fallback;
    /** Printed words for known values — `{ alternate: "Alternativposition", primary: "" }`.
     *  A lookup, not a computation; an empty word hides the run. */
    labels?: Record<string, string>;
    /** How the bound value reads — applies when `text` is a single expression. */
    format?: ValueFormat;
    /** HTML renderers only: a class for the document's css (a small "net" under a price). */
    className?: string;
    bold?: boolean;
    italic?: boolean;
    /** Editable in the preview; the value is stored under this key. */
    slot?: string;
}

export interface ITextBlock extends IBlockBase {
    type: "text";
    value: Inline;
    /** Format of a single-expression `value`; parts carry their own. */
    format?: ValueFormat;
    slot?: string;
}

/** Address window: lines, empty ones dropped after binding. */
export interface IAddressBlock extends IBlockBase {
    type: "address";
    lines: Inline[];
}

/** A picture inside a table cell — a position's image. */
export interface ICellImage {
    /** An asset hid, or an expression resolving to one. */
    image: Bound;
    /** Where to look when `image` is empty or unreadable — "the position's
     *  picture, else the variant's, else the product's". */
    fallback?: Fallback;
    /** mm */
    width?: number;
    height?: number;
    /** Use the asset's preview rather than the original. */
    preview?: boolean;
}

export type ICellPart = ITextRun | ICellImage;

export interface ITableColumn {
    label?: Bound;
    /** Relative width; the renderer normalizes the row to 100%. */
    width?: number;
    align?: "left" | "center" | "right";
    cell: ICellPart[];
}

export interface ITableBlock extends IBlockBase {
    type: "table";
    /** Expression resolving to the array of rows. */
    repeat: Bound;
    columns: ITableColumn[];
    /** Show the header row (default true); a PDF repeats it on every page.
     *  `false` leaves the header out entirely. */
    headerRepeat?: boolean;
    /** A css class per row from the row's data — `"{{context(item:/type;)}}"`
     *  gives an alternate position `row-alternate` for the document's css. */
    rowClass?: Bound;
}

export interface ITotalsRow {
    label: Inline;
    value: Inline;
    /** Format of a single-expression `value`. */
    format?: ValueFormat;
    strong?: boolean;
    /** One row per entry (scope `item`) — the tax lines, one per rate. */
    repeat?: Bound;
}

export interface ITotalsBlock extends IBlockBase {
    type: "totals";
    rows: ITotalsRow[];
}

export interface IImageBlock extends IBlockBase {
    type: "image";
    /** An asset hid, or an expression resolving to one. */
    asset: Bound;
    /** Where to look when `asset` is empty or unreadable. */
    fallback?: Fallback;
    /** mm */
    width?: number;
    height?: number;
    /** Use the asset's preview rather than the original. */
    preview?: boolean;
    /** Drawn as a circle, like an avatar next to a signature. */
    round?: boolean;
}

/** A text drawn as a QR code: a ticket token, a link. */
export interface IQrCodeBlock extends IBlockBase {
    type: "qrCode";
    /** The text the code holds, or an expression resolving to it. Empty draws nothing. */
    value: Bound;
    /** Edge length in mm. */
    size?: number;
}

export interface ISpacerBlock extends IBlockBase {
    type: "spacer";
    /** mm */
    height: number;
}

/** Side-by-side blocks (delivery/payment terms, the contact person). */
export interface IColumnsBlock extends IBlockBase {
    type: "columns";
    columns: Array<{ width?: number; blocks: IAnyBlock[] }>;
}

/** A Markdown body — the website's content block (formerly herp-website-blocks' `contentBlock`), and
 *  formatted text typed by a person in an e-mail (a reply). */
export interface IMarkdownBlock extends IBlockBase {
    type: "markdown";
    body: Bound;
}

/** A link that looks like a button — the call to action of an e-mail. Its style token's
 *  `background` and `color` paint it; the token's `align` places it. */
export interface IButtonBlock extends IBlockBase {
    type: "button";
    label: Bound;
    /** Where it leads: an http(s), mailto or tel link; anything else draws no button. */
    href: Bound;
}

export type IBlock =
    | ITextBlock
    | IAddressBlock
    | ITableBlock
    | ITotalsBlock
    | IImageBlock
    | IQrCodeBlock
    | ISpacerBlock
    | IColumnsBlock
    | IMarkdownBlock
    | IButtonBlock;

/**
 * A block an app brings itself. Its type carries the app's name as namespace
 * (`website.herp.app/hero`), so it can never meet a block of this package,
 * which has none. The app's own interface says what else it holds.
 */
export interface IAppBlock extends IBlockBase {
    type: `${string}/${string}`;
}

/** A block as a document may hold it: one of this package, or one of an app. */
export type IAnyBlock = IBlock | IAppBlock;

/**
 * One named source a document reads (`{{context(<name>:/…;)}}`) — the document's DATA CONTRACT.
 *
 * Declared, not yet resolved: today the workflow decides what it hands in (`data`, `scopes`), and
 * this says what the document expects, so a render can refuse early and the coming designer knows
 * which keys its pill picker may offer. `entity` is the seam for sources the APP should fetch
 * itself — company data for a footer (bank account, register court) that lives in a record of the
 * job's tenant; `node` names a workflow node whose outputs are handed in.
 */
export interface IDataSource {
    label?: string;
    /** Missing it fails the render instead of printing a gap. */
    required?: boolean;
    /** `<bundle>/<entity>` the app resolves in the job's tenant (prepared, not resolved yet). */
    entity?: string;
    /** `<app>/<node>` whose outputs the workflow hands in as this scope. */
    node?: string;
    /** One record or a list — for an `entity` source. */
    select?: "single" | "list";
}

/**
 * What every block document has, whatever it is rendered to. A target's own
 * document type extends it — the PDF app's template adds page setup and css.
 */
export interface IBlockDocument {
    /** Locale numbers and dates are printed in (default "de-DE"). */
    locale?: string;
    /** Currency of plain numbers formatted as `currency` (default "EUR");
     *  a measure's own ISO unit wins. */
    currency?: string;
    /** What this document expects to be handed (see IDataSource). */
    data?: Record<string, IDataSource>;
    styles?: Record<string, IStyleToken>;
    blocks: IAnyBlock[];
}

/** Values an editor put into the document's slots, keyed by slot key. */
export type ISlotOverrides = Record<string, string>;
