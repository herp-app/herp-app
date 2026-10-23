import type { IBlock } from "./types.js";
import type { Target } from "./props.js";
import { blockTypeOf, blockTypes } from "./blockTypes/index.js";

/**
 * @file What follows from the registry's targets: the blocks of one target,
 * a block as one target sees it (its top-level properties of other targets
 * left out), and the renderer map every target app implements.
 *
 * A target on a block is a promise that the target's renderer draws it. Each
 * renderer map is declared `satisfies BlockRenderers<…>`, so adding a target
 * to a block breaks that target's build until its renderer handles the block.
 */

type Defs = typeof blockTypes;

export type BlockName = keyof Defs;

/** The block types target T renders. */
export type BlockNameOf<T extends Target> = { [N in BlockName]: T extends Defs[N]["targets"][number] ? N : never }[BlockName];

/** The blocks target T renders. */
export type BlockOf<T extends Target> = Extract<IBlock, { type: BlockNameOf<T> }>;

/** Top-level properties of block N that target T does not read. */
type ForeignProps<N extends BlockName, T extends Target> = {
    [K in keyof Defs[N]["props"]]: Defs[N]["props"][K] extends { targets: readonly (infer X)[] } ? (T extends X ? never : K) : never;
}[keyof Defs[N]["props"]];

/**
 * Block N as target T sees it: the top-level properties T does not read are
 * left out. Nested ones (a table cell's className) stay, and a helper typed
 * with the full interface sees them all again — validateBlocks reports both.
 */
export type BlockFor<T extends Target, N extends BlockName> = Omit<Extract<IBlock, { type: N }>, ForeignProps<N, T> & string>;

/** Exactly the block types of T, each with its renderer — a missing entry fails to compile, and so
 *  does a foreign one written in the map literal (not one that comes in through a spread). */
export type BlockRenderers<T extends Target, A extends unknown[], R> = {
    [N in BlockNameOf<T>]: (block: BlockFor<T, N>, ...args: A) => R;
};

/** Whether `block` (runtime JSON) is a known block type that target T renders. */
export function isBlockOf<T extends Target>(block: IBlock, target: T): block is BlockOf<T> {
    return blockTypeOf(block.type)?.targets.includes(target) === true;
}

/**
 * Hands one block to its renderer. An unknown block type, or one the target
 * does not render, throws: it is an authoring or version mismatch and must be
 * visible, not silently dropped from a document.
 */
export function renderBlock<T extends Target, A extends unknown[], R>(
    target: T,
    renderers: BlockRenderers<T, A, R>,
    block: IBlock,
    ...args: A
): R {
    if (!isBlockOf(block, target)) {
        const type = String(block.type);
        throw new Error(blockTypeOf(type)
            ? `Block type "${type}" is not available for ${target}`
            : `Unknown block type "${type}"`);
    }
    // The one step TS cannot follow (a correlated union): the renderer under
    // `block.type` takes exactly that block.
    const render = renderers[block.type as BlockNameOf<T>] as unknown as (block: IBlock, ...args: A) => R;
    return render(block, ...args);
}
