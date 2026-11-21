import type { ICellPart, Inline, ISpacerBlock, ITableColumn, ITextBlock } from "./types.js";
import type { IBlockTypeDef, PropFor, Props } from "./props.js";
import type { BlockFor, BlockOf, BlockRenderers } from "./targets.js";
import { blockBase } from "./blockTypes/base.js";

/**
 * @file Compile-time specs of the registry contract, checked by
 * `pnpm run typecheck` (tsconfig.test.json), never run: each
 * `@ts-expect-error` line must fail to compile for the reason in its comment,
 * and the lines without one must compile. If a check stops failing, its
 * `@ts-expect-error` becomes unused and tsc reports that.
 */

const HID = "BlockDesignerType.000000000000000000000000";
const height = { kind: "number", unit: "mm", label: "Height", required: true } as const;

// --- Descriptors are held to their interface -------------------------------

export const complete = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a key of the interface is not described
export const missingKey = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a described key the interface does not have
export const extraKey = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase, height, colour: { kind: "bound", label: "Colour" } } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a kind that does not fit the key's TS type (number)
export const wrongKind = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase, height: { kind: "boolean", label: "Height", required: true } } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a required key not marked required
export const notRequired = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase, height: { kind: "number", label: "Height" } } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error an optional key marked required
export const wronglyRequired = { _hid: HID, label: "Spacer", targets: ["pdf"], props: { ...blockBase, style: { kind: "style", label: "Style", required: true }, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a target nobody renders to
export const unknownTarget = { _hid: HID, label: "Spacer", targets: ["print"], props: { ...blockBase, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

// @ts-expect-error a hid of another type
export const wrongHid = { _hid: "FieldWidgetType.000000000000000000000000", label: "Spacer", targets: ["pdf"], props: { ...blockBase, height } } as const satisfies IBlockTypeDef<ISpacerBlock>;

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
    text: { label: "Text", props: { text: { kind: "bound", label: "Text", required: true }, fallback: { kind: "fallback", label: "Else" }, labels: { kind: "labels", label: "Words" }, format: { kind: "enum", label: "Format", values: { currency: "", number: "", percent: "", date: "", dateLong: "" } }, className: { kind: "className", label: "Class" }, bold: { kind: "boolean", label: "Bold" }, italic: { kind: "boolean", label: "Italic" }, slot: { kind: "slot", label: "Slot" } } },
    image: { label: "Image", props: { image: { kind: "asset", label: "Image", required: true }, fallback: { kind: "fallback", label: "Else" }, width: { kind: "number", label: "W" }, height: { kind: "number", label: "H" }, preview: { kind: "boolean", label: "Preview" } } },
} };

// @ts-expect-error an untagged union with a member left out
export const partsMissing: PropFor<ICellPart[]> = { kind: "list", label: "Cell", variants: { text: parts.variants.text } };

// @ts-expect-error a list of objects described as a list of scalars
export const columnsAsScalars: Props<{ columns: ITableColumn[] }> = { columns: { kind: "list", label: "Columns", required: true, of: { kind: "bound", label: "Column" } } };

// --- The registry and the targets ------------------------------------------

// @ts-expect-error the website's markdown is no PDF block
export const markdownInPdf: BlockOf<"pdf"> = { type: "markdown", body: "# x" };

export const markdownOnWeb: BlockOf<"web"> = { type: "markdown", body: "# x" };

export const buttonInMail: BlockOf<"mail"> = { type: "button", label: "Ansehen", href: "https://example.org" };

// @ts-expect-error a button is no PDF block
export const buttonInPdf: BlockOf<"pdf"> = { type: "button", label: "Ansehen", href: "https://example.org" };

// @ts-expect-error a PDF renderer map that misses a block type
export const pdfMissing = { text: () => "" } satisfies BlockRenderers<"pdf", [], string>;

const pdf = { text: () => "", address: () => "", table: () => "", totals: () => "", image: () => "", qrCode: () => "", spacer: () => "", columns: () => "" };

export const pdfComplete = pdf satisfies BlockRenderers<"pdf", [], string>;

// @ts-expect-error a PDF renderer map with a block the PDF does not render
export const pdfForeign = { ...pdf, markdown: () => "" } satisfies BlockRenderers<"pdf", [], string>;

// className needs a stylesheet: a mail renderer's map entry cannot read it (top level only).
export const pdfClass = (block: BlockFor<"pdf", "text">): string | undefined => block.className;

// @ts-expect-error a property the target does not read is not there to read
export const mailClass = (block: BlockFor<"mail", "text">): string | undefined => block.className;

export const mailText = (block: BlockFor<"mail", "text">): ITextBlock["value"] => block.value;
