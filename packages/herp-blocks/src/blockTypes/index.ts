import type { IBlock } from "../types.js";
import type { IBlockRegistry, IBlockTypeDef, IBlockTypeEntry } from "../props.js";
import { address } from "./address.js";
import { button } from "./button.js";
import { columns } from "./columns.js";
import { image } from "./image.js";
import { markdown } from "./markdown.js";
import { qrCode } from "./qrCode.js";
import { spacer } from "./spacer.js";
import { table } from "./table.js";
import { text } from "./text.js";
import { totals } from "./totals.js";

/**
 * @file The block registry of the package's own blocks: one descriptor per
 * member of `IBlock`, keyed by the block's `type`. A block type without a
 * descriptor (or a descriptor without a block type) fails to compile here.
 * An app's own blocks are not in here, its document type lists them.
 */

type BlockTypeDefs = { [N in IBlock["type"]]: IBlockTypeDef<Extract<IBlock, { type: N }>> };

export const blockTypes = { text, address, table, totals, image, qrCode, spacer, columns, markdown, button } as const satisfies BlockTypeDefs;

/** The same descriptors as plain data, for the generic walkers. */
export const blockRegistry: IBlockRegistry = blockTypes;

/** The descriptor of a block `type` from runtime JSON — own keys only, so "constructor" or "__proto__" is no block type. */
export function blockTypeOf(type: unknown, registry: IBlockRegistry = blockRegistry): IBlockTypeEntry | undefined {
    return typeof type === "string" && Object.hasOwn(registry, type) ? registry[type] : undefined;
}
