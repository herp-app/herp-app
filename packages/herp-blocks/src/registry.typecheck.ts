import type { Bound, IBlock, IBlockBase, ICellPart, Inline, ISpacerBlock, ITableColumn, ITextBlock } from "./types.js";
import type { IBlockTypeDef, PropFor, Props } from "./props.js";
import type { BlockFor, BlockOf, BlockRenderers } from "./documentType.js";
import { defineDocumentType } from "./documentType.js";
import { blockBase } from "./blockTypes/base.js";
import { blockTypes } from "./blockTypes/index.js";

/**
 * @file Compile-time specs of the registry contract, checked by
 * `pnpm run typecheck` (tsconfig.test.json), never run: each
 * `@ts-expect-error` line must fail to compile for the reason in its comment,
 * and the lines without one must compile. If a check stops failing, its
 * `@ts-expect-error` becomes unused and tsc reports that.
 */

const HID = "BlockDesignerType.000000000000000000000000";
const DOC = "BlockDocumentType.000000000000000000000000";
const height = { kind: "number", unit: "mm", label: "Height", required: true } as const;

// --- Descriptors are held to their interface -------------------------------

export const complete = { _hid: HID, label: "Spacer", props: { ...blockBase, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a key of the interface is not described
export const missingKey = { _hid: HID, label: "Spacer", props: { ...blockBase } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a described key the interface does not have
export const extraKey = { _hid: HID, label: "Spacer", props: { ...blockBase, height, colour: { kind: "bound", label: "Colour" } } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a kind that does not fit the key's TS type (number)
export const wrongKind = { _hid: HID, label: "Spacer", props: { ...blockBase, height: { kind: "boolean", label: "Height", required: true } } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a required key not marked required
export const notRequired = { _hid: HID, label: "Spacer", props: { ...blockBase, height: { kind: "number", label: "Height" } } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error an optional key marked required
export const wronglyRequired = { _hid: HID, label: "Spacer", props: { ...blockBase, style: { kind: "style", label: "Style", required: true }, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a block type names no targets, its document types list it
export const withTargets = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a hid of another type
export const wrongHid = { _hid: "FieldWidgetType.000000000000000000000000", label: "Spacer", props: { ...blockBase, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// --- Kinds fit the TS type -------------------------------------------------

export const align: PropFor<ITableColumn["align"] & string> = { kind: "enum", label: "Align", values: { left: "L", center: "C", right: "R" } };

// @ts-expect-error an enum that misses a value of the union
export const alignMissing: PropFor<ITableColumn["align"] & string> = { kind: "enum", label: "Align", values: { left: "L", center: "C" } };

// @ts-expect-error an enum with a value the union does not have
export const alignExtra: PropFor<ITableColumn["align"] & string> = { kind: "enum", label: "Align", values: { left: "L", center: "C", right: "R", justify: "J" } };

// @ts-expect-error a default of the wrong type
export const wrongDefault: PropFor<boolean> = { kind: "boolean", label: "Bold", default: "yes" };

// @ts-expect-error a plain bound text where the type is Inline (text or parts)
export const boundForInline: PropFor<Inline> = { kind: "bound", label: "Text" };

// @ts-expect-error a repeat on a kind that is no bound text
export const repeatOnSlot: PropFor<string> = { kind: "slot", label: "Slot", repeat: true };

export const parts: PropFor<ICellPart[]> = { kind: "list", label: "Cell", variants: {
    text: { label: "Text", props: { text: { kind: "bound", label: "Text", required: true }, fallback: { kind: "fallback", label: "Else" }, labels: { kind: "labels", label: "Words" }, format: { kind: "enum", label: "Format", values: { currency: "", price: "", number: "", percent: "", date: "", dateLong: "" } }, className: { kind: "className", label: "Class" }, bold: { kind: "boolean", label: "Bold" }, italic: { kind: "boolean", label: "Italic" }, slot: { kind: "slot", label: "Slot" } } },
    image: { label: "Image", props: { image: { kind: "asset", label: "Image", required: true }, fallback: { kind: "fallback", label: "Else" }, width: { kind: "number", label: "W" }, height: { kind: "number", label: "H" }, preview: { kind: "boolean", label: "Preview" } } },
} };

// @ts-expect-error an untagged union with a member left out
export const partsMissing: PropFor<ICellPart[]> = { kind: "list", label: "Cell", variants: { text: parts.variants.text } };

// @ts-expect-error a list of objects described as a list of scalars
export const columnsAsScalars: Props<{ columns: ITableColumn[] }> = { columns: { kind: "list", label: "Columns", required: true, of: { kind: "bound", label: "Column" } } };

// --- Document types ---------------------------------------------------------

const { text, address, table, totals, image, qrCode, spacer, columns, markdown, button } = blockTypes;

/** Draws like the PDF app: a stylesheet, no round images. */
const print = defineDocumentType()({ _hid: DOC, name: "test.herp.app/print", label: "Print", capabilities: ["stylesheet"], blocks: { text, address, table, totals, image, qrCode, spacer, columns } });

/** Draws like the e-mail app: round images, no stylesheet. */
const letter = defineDocumentType()({ _hid: DOC, name: "test.herp.app/letter", label: "Letter", capabilities: ["roundImage"], blocks: { text, image, markdown, button } });

// @ts-expect-error markdown is no block of the print document type
export const markdownInPrint: BlockOf<typeof print> = { type: "markdown", body: "# x" };

export const markdownInLetter: BlockOf<typeof letter> = { type: "markdown", body: "# x" };

export const buttonInLetter: BlockOf<typeof letter> = { type: "button", label: "Ansehen", href: "https://example.org" };

// @ts-expect-error a button is no block of the print document type
export const buttonInPrint: BlockOf<typeof print> = { type: "button", label: "Ansehen", href: "https://example.org" };

// @ts-expect-error a renderer map that misses a block type of its document type
export const printMissing = { text: () => "" } satisfies BlockRenderers<typeof print, [], string>;

const printRenderers = { text: () => "", address: () => "", table: () => "", totals: () => "", image: () => "", qrCode: () => "", spacer: () => "", columns: () => "" };

export const printComplete = printRenderers satisfies BlockRenderers<typeof print, [], string>;

// @ts-expect-error a renderer map with a block its document type does not list
export const printForeign = { ...printRenderers, markdown: () => "" } satisfies BlockRenderers<typeof print, [], string>;

// className needs a stylesheet: a renderer without one cannot read it (top level only).
export const printClass = (block: BlockFor<typeof print, "text">): string | undefined => block.className;

// @ts-expect-error a property whose capability the document type lacks is not there to read
export const letterClass = (block: BlockFor<typeof letter, "text">): string | undefined => block.className;

export const letterText = (block: BlockFor<typeof letter, "text">): ITextBlock["value"] => block.value;

export const letterRound = (block: BlockFor<typeof letter, "image">): boolean | undefined => block.round;

// @ts-expect-error a round image is a capability the print document type does not list
export const printRound = (block: BlockFor<typeof print, "image">): boolean | undefined => block.round;

// @ts-expect-error a document type carries a hid of its own type
export const blockHid = defineDocumentType()({ _hid: HID, name: "test.herp.app/print", label: "Print", capabilities: [], blocks: { text } });

// @ts-expect-error a document type name carries its app's name as namespace
export const noNamespace = defineDocumentType()({ _hid: DOC, name: "print", label: "Print", capabilities: [], blocks: { text } });

// @ts-expect-error a descriptor listed under another block's name
export const wrongName = defineDocumentType()({ _hid: DOC, name: "test.herp.app/print", label: "Print", capabilities: [], blocks: { text: image } });

// --- Blocks of an app -------------------------------------------------------

interface IHeroBlock extends IBlockBase {
    type: "test.herp.app/hero";
    title: Bound;
    image?: Bound;
}

const hero = { _hid: HID, label: "Hero", props: { ...blockBase, title: { kind: "bound", label: "Title", required: true }, image: { kind: "asset", label: "Image" } } } as const satisfies IBlockTypeDef<IHeroBlock>;

/** An app's document type: blocks of the package next to its own, named with the app's name. */
const page = defineDocumentType<IBlock | IHeroBlock>()({ _hid: DOC, name: "test.herp.app/page", label: "Page", capabilities: [], blocks: { text, columns, "test.herp.app/hero": hero } });

export const heroOnPage: BlockOf<typeof page> = { type: "test.herp.app/hero", title: "Willkommen" };

export const pageRenderers = { text: () => "", columns: () => "", "test.herp.app/hero": (block) => block.title } satisfies BlockRenderers<typeof page, [], string>;

// @ts-expect-error a renderer gets the block as its interface says, with no other key
export const pageWrongKey = { text: () => "", columns: () => "", "test.herp.app/hero": (block) => block.subtitle } satisfies BlockRenderers<typeof page, [], string>;

// @ts-expect-error a renderer map that misses the app's own block
export const pageMissing = { text: () => "", columns: () => "" } satisfies BlockRenderers<typeof page, [], string>;

// @ts-expect-error a block the document type's blocks do not include (its union names the package's blocks only)
export const unknownBlock = defineDocumentType()({ _hid: DOC, name: "test.herp.app/page", label: "Page", capabilities: [], blocks: { text, "test.herp.app/hero": hero } });

// A nested list takes the app's blocks next to the package's.
export const nested: BlockOf<typeof page> = { type: "columns", columns: [{ blocks: [{ type: "text", value: "x" }, heroOnPage] }] };
