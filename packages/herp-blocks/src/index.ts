export type {
    Bound,
    Fallback,
    IAddressBlock,
    IAnyBlock,
    IAppBlock,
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
export type { IDateFormatting } from "./format.js";
export type {
    IAppBlocks,
    IBlockRegistry,
    IBlockTypeDef,
    IBlockTypeEntry,
    IDocumentTypeEntry,
    IDocumentTypeRecord,
    IPropDef,
    IPropDefs,
    PropFor,
    PropKind,
    Props,
    StringKind,
} from "./props.js";
export { CAPABILITIES } from "./props.js";
export { blockRegistry, blockTypeOf, blockTypes } from "./blockTypes/index.js";
export { align, blockBase, valueFormat } from "./blockTypes/base.js";
export type { BlockFor, BlockNameOf, BlockOf, BlockRenderers, IDocumentType, IDocumentTypeDef } from "./documentType.js";
export { defineDocumentType, isBlockOf, renderBlock } from "./documentType.js";
export { appBlocksIssues, appBlocksOf, documentTypesOf } from "./appBlocks.js";
export type { IBlockIssue, IValidateOptions } from "./validate.js";
export { validateBlocks } from "./validate.js";

/**
 * @file Public surface of herp-blocks: the block model types, the binding
 * helpers every renderer shares, value formatting, the block registry with
 * the descriptors of the package's own blocks and the property fragments they
 * share (an app describes its own blocks with them), document types (what one
 * renderer draws, with the types derived from it), an app's block registration
 * for the core, and validation.
 */
