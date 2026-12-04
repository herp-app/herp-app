import type { IAnyBlock, IBlock } from "./types.js";
import type { IBlockTypeDef, IDocumentTypeEntry } from "./props.js";
import { blockTypeOf } from "./blockTypes/index.js";
import { DOCUMENT_TYPE_HID, appOfDocumentType, isOwnBlockOf } from "./names.js";

/**
 * @file Document types: what one renderer draws. An app declares a document
 * type per kind of document it renders (a PDF template, an e-mail) and lists
 * in it the block types its renderer draws: blocks of this package, and
 * blocks of its own under the app's name (`website.herp.app/hero`). An app
 * with several renderers declares one document type for each. The package
 * itself knows no renderer, so no block names where it is drawn.
 *
 * The app's name is the namespace, not its bundle: several apps can share a
 * bundle, and an app's name is unique in a herp system.
 *
 * What follows from a document type is here too: its blocks as types, a block
 * as its renderer sees it (the top-level properties that need a capability
 * the renderer lacks left out), the renderer map the app implements, and the
 * dispatch to it.
 *
 * A block in a document type is a promise that the renderer draws it. Each
 * renderer map is declared `satisfies BlockRenderers<typeof documentType, …>`,
 * so listing a block breaks the app's build until its renderer handles it.
 */

type BlockUnion = { type: string };

/** One descriptor per listed member of U, under the member's `type`. */
type BlockDefs<U extends BlockUnion> = { readonly [N in U["type"]]?: IBlockTypeDef<Extract<U, { type: N }>> };

/**
 * A document type as an app writes it. U is the union of the block interfaces
 * it may list: the package's blocks, or those and the app's own.
 */
export interface IDocumentTypeDef<U extends BlockUnion = IBlock> {
    /** herp-cli hid. It identifies the document type's record in the core, nothing links by it. */
    _hid: `BlockDocumentType.${string}`;
    /** `<app name>/<name>`, for example `pdf.herp.app/document`: what a field names to say which
     *  documents it holds. */
    name: `${string}/${string}`;
    label: string;
    description?: string;
    /** What the renderer can do beyond drawing its blocks. A property that `requires` a capability
     *  missing here is ignored (see CAPABILITIES). */
    capabilities: readonly string[];
    /** The block types the renderer draws, by block `type`. */
    blocks: BlockDefs<U>;
}

/** The keys of `blocks` that name no member of U: written in a definition, they fail to compile. */
type ForeignBlocks<D extends { blocks: object }, U extends BlockUnion> = {
    blocks: { [K in Exclude<keyof D["blocks"], U["type"]>]: never };
};

/**
 * A document type as `defineDocumentType` returns it: the definition as
 * written, and the block union it was declared with. `blockUnion` exists for
 * the compiler only and is never set.
 */
export type IDocumentType<D, U extends BlockUnion> = D & { readonly blockUnion?: U };

/** What the types below read of a document type. */
interface IDocumentTypeShape {
    readonly capabilities: readonly string[];
    readonly blocks: object;
    readonly blockUnion?: BlockUnion;
}

type UnionOf<D extends IDocumentTypeShape> = NonNullable<D["blockUnion"]>;

/** The block types document type D draws. */
export type BlockNameOf<D extends IDocumentTypeShape> = keyof D["blocks"] & string;

/** The blocks document type D draws. */
export type BlockOf<D extends IDocumentTypeShape> = Extract<UnionOf<D>, { type: BlockNameOf<D> }>;

/** Top-level properties of block N that need a capability D does not list. */
type Unread<D extends IDocumentTypeShape, N extends BlockNameOf<D>> = D["blocks"][N] extends { readonly props: infer P }
    ? { [K in keyof P]: P[K] extends { readonly requires: infer C } ? (C extends D["capabilities"][number] ? never : K) : never }[keyof P]
    : never;

/**
 * Block N as the renderer of D sees it: the top-level properties D cannot read
 * are left out. Nested ones (a table cell's className) stay, and a helper typed
 * with the full interface sees them all again. validateBlocks reports both.
 */
export type BlockFor<D extends IDocumentTypeShape, N extends BlockNameOf<D>> = Omit<Extract<UnionOf<D>, { type: N }>, Unread<D, N> & string>;

/** Exactly the block types of D, each with its renderer. A missing entry fails to compile, and so
 *  does a foreign one written in the map literal (not one that comes in through a spread). */
export type BlockRenderers<D extends IDocumentTypeShape, A extends unknown[], R> = {
    [N in BlockNameOf<D>]: (block: BlockFor<D, N>, ...args: A) => R;
};

/** Refuses what the compiler cannot see, or what reaches the function from plain JS. */
function assertDocumentType(definition: IDocumentTypeEntry): void {
    if (!DOCUMENT_TYPE_HID.test(String(definition._hid))) {
        throw new Error(`"${String(definition._hid)}" is no document type hid. It has the form BlockDocumentType.<hid>, the hid from herp-cli.`);
    }
    const app = appOfDocumentType(definition.name);
    if (app === undefined) {
        throw new Error(`"${String(definition.name)}" is no document type name. It has the form <app name>/<name>.`);
    }
    for (const [type, entry] of Object.entries(definition.blocks)) {
        const own = blockTypeOf(type);
        if (own) {
            if (entry?._hid !== own._hid) {
                throw new Error(`Block type "${type}" is a block of herp-blocks. ${definition.name} can only list it as it is, an own block needs an own name.`);
            }
            continue;
        }
        if (!isOwnBlockOf(type, app)) {
            throw new Error(`Block type "${type}" does not belong to ${app}. An own block is named ${app}/<name>.`);
        }
    }
}

/**
 * Declares a document type. Called in two steps, because the block union is
 * given and the definition is read from what is written:
 * `defineDocumentType<IBlock | IHeroBlock>()({ name: "website.herp.app/page", … })`.
 * Without own blocks the union is left out: `defineDocumentType()({ … })`.
 */
export function defineDocumentType<U extends BlockUnion = IBlock>() {
    return <const D extends IDocumentTypeDef<U>>(definition: D & ForeignBlocks<D, U>): IDocumentType<D, U> => {
        assertDocumentType(definition);
        return definition;
    };
}

/** Whether `block` is of a block type the document type lists. Runtime JSON is fine, only its `type` is read. */
export function isBlockOf(block: IAnyBlock | { type: string }, documentType: IDocumentTypeEntry): boolean {
    return blockTypeOf(block.type, documentType.blocks) !== undefined;
}

/**
 * Hands one block to its renderer. An unknown block type, or one the document
 * type does not list, throws: it is an authoring or version mismatch and must
 * be visible, not silently dropped from a document.
 */
export function renderBlock<D extends IDocumentTypeShape & IDocumentTypeEntry, A extends unknown[], R>(
    documentType: D,
    renderers: BlockRenderers<D, A, R>,
    block: IAnyBlock,
    ...args: A
): R {
    const type = String(block.type);
    if (!isBlockOf(block, documentType)) {
        throw new Error(blockTypeOf(type)
            ? `Block type "${type}" is not available for ${documentType.name}`
            : `Unknown block type "${type}"`);
    }
    // The one step TS cannot follow (a correlated union): the renderer under
    // `block.type` takes exactly that block.
    const render = (renderers as unknown as Record<string, (block: IAnyBlock, ...args: A) => R>)[type];
    return render(block, ...args);
}
