export type {
    Bound,
    Fallback,
    IAddressBlock,
    IBlock,
    IBlockBase,
    IBlockDocument,
    IButtonBlock,
    ICellImage,
    ICellPart,
    IColumnsBlock,
    IDataSource,
    IImageBlock,
    IQrCodeBlock,
    IMarkdownBlock,
    Inline,
    ISlotOverrides,
    ISpacerBlock,
    IStyleToken,
    ITableBlock,
    ITableColumn,
    ITextBlock,
    ITextPart,
    ITextRun,
    ITotalsBlock,
    ITotalsRow,
    ValueFormat,
} from "./types.js";
export type { IBindScope, IFormatting } from "./bind.js";
export {
    bind,
    bindFormatted,
    bindInline,
    bindValue,
    boundOrOverride,
    fallbacksOf,
    resolverContext,
    rowPrefix,
    rowsOf,
    slotKey,
} from "./bind.js";
export { formatValue } from "./format.js";
export type {
    IBlockRegistry,
    IBlockTypeDef,
    IBlockTypeEntry,
    IPropDef,
    IPropDefs,
    PropFor,
    PropKind,
    Props,
    StringKind,
    Target,
} from "./props.js";
export { TARGETS } from "./props.js";
export { blockRegistry, blockTypeOf, blockTypes } from "./blockTypes/index.js";
export type { BlockFor, BlockName, BlockNameOf, BlockOf, BlockRenderers } from "./targets.js";
export { isBlockOf, renderBlock } from "./targets.js";
export type { IBlockIssue, IValidateOptions } from "./validate.js";
export { validateBlocks } from "./validate.js";

/**
 * @file Public surface of herp-blocks: the block model types, the binding
 * helpers every renderer shares, value formatting, and the block registry —
 * descriptors, the per-target types derived from them, and validation.
 */
