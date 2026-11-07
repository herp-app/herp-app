import type { Fallback, IBlock, Inline } from "./types.js";

/**
 * @file The block registry's property vocabulary, and `Props<T>`: the mapped
 * type that holds a descriptor to its block interface. The interfaces in
 * types.ts stay the one definition of a block's shape; a descriptor only says
 * what each key MEANS — a bound text, a size in mm, a style token — because a
 * TS `string` cannot tell a designer, a validator or a renderer that.
 *
 * The compiler checks every descriptor: each interface key is described and
 * no other, the kind fits the key's TS type, `required` matches the key's
 * optionality, an enum lists exactly the union's values, a default has the
 * key's type. "No other key" and "no extra value" are excess-property checks:
 * they see only what is written in the literal itself, so a shared fragment
 * that is spread in (blockTypes/base.ts) carries its own `satisfies`. The
 * vocabulary grows only when a block needs a new kind.
 */

/** Where a block document is rendered. */
export const TARGETS = ["pdf", "mail", "web"] as const;
export type Target = (typeof TARGETS)[number];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;
type IsUnion<T> = [T] extends [UnionToIntersection<T>] ? false : true;

interface IPropBase {
    label: string;
    description?: string;
    /** Only these targets read the property; it applies where they meet the block's targets. */
    targets?: readonly Target[];
    /** Binds against the row of the nearest repeat (scopes `item` and `index`). */
    scope?: "item";
}

/** What a string means — TS only sees `string`. */
export type StringKind = "bound" | "markdown" | "asset" | "style" | "slot" | "className";

type BoundProp = IPropBase & {
    kind: "bound";
    default?: string;
    /** Resolves to the list of rows; the properties marked `scope: "item"` bind per row. */
    repeat?: true;
};
type StringProp = IPropBase & { kind: Exclude<StringKind, "bound">; default?: string };
type NumberProp = IPropBase & {
    kind: "number";
    /** mm and pt are absolute sizes; ratio is relative to its siblings. */
    unit?: "mm" | "pt" | "ratio";
    min?: number;
    max?: number;
    default?: number;
};
type BooleanProp = IPropBase & { kind: "boolean"; default?: boolean };
/** Every member of the TS union with its label — a missing value is an error, and so is an extra one written in the literal. */
type EnumProp<V extends string> = IPropBase & { kind: "enum"; values: { readonly [K in V]: string }; default?: V };
type InlineProp = IPropBase & { kind: "inline" };
type FallbackProp = IPropBase & { kind: "fallback" };
type LabelsProp = IPropBase & { kind: "labels" };
/** Nested blocks — the designer's block tree, never a form field. */
type BlocksProp = IPropBase & { kind: "blocks" };

type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];
type AllKeys<T> = T extends unknown ? keyof T : never;
/** The keys that tell one member of an untagged union apart: required in it, absent from the others. */
type Markers<U, All = U> = U extends unknown ? Exclude<RequiredKeys<U>, AllKeys<Exclude<All, U>>> : never;
/** One variant per union member, named by its marker key — the renderer's `"image" in part`. */
type Variants<U> = {
    [M in Markers<U> & string]: { label: string; props: Props<Extract<U, Record<M, unknown>>> };
};

type ListProp<E> = IPropBase & { kind: "list"; itemLabel?: string } & (
    [E] extends [object]
        ? (IsUnion<E> extends true ? { variants: Variants<E> } : { props: Props<E> })
        : { of: PropFor<E> }
);

/** The descriptor shapes that may describe a value of TS type V. */
export type PropFor<V> =
    Same<V, IBlock[]> extends true ? BlocksProp
    : Same<V, Inline> extends true ? InlineProp
    : Same<V, Fallback> extends true ? FallbackProp
    : Same<V, Record<string, string>> extends true ? LabelsProp
    : [V] extends [boolean] ? BooleanProp
    : [V] extends [number] ? NumberProp
    : [V] extends [string] ? (string extends V ? BoundProp | StringProp : EnumProp<V>)
    : [V] extends [readonly (infer E)[]] ? ListProp<E>
    : { error: "no property kind for this TS type — extend PropFor" };

type Requirement<T, K extends keyof T> = {} extends Pick<T, K> ? { required?: never } : { required: true };

/** Every key of T except the `type` discriminator, each described. */
export type Props<T> = {
    [K in Exclude<keyof T, "type">]-?: PropFor<NonNullable<T[K]>> & Requirement<T, K>;
};

/** A block type of the BlockDesigner: what the palette, the property form and the validator know of it. */
export interface IBlockTypeDef<B extends { type: string }> {
    /** herp-cli hid; the core's BlockDesignerType records will carry it. */
    _hid: `BlockDesignerType.${string}`;
    label: string;
    description?: string;
    /** Material icon of the palette entry. */
    icon?: string;
    /** The targets whose renderer draws this block — a promise each target's renderer map is compiled against. */
    targets: readonly Target[];
    props: Props<B>;
}

export type PropKind = StringKind | "number" | "boolean" | "enum" | "inline" | "fallback" | "labels" | "blocks" | "list";

/** A property descriptor as plain data — the erased view the generic walkers (validation, later the form) read. */
export interface IPropDef {
    readonly kind: PropKind;
    readonly label: string;
    readonly description?: string;
    readonly targets?: readonly Target[];
    readonly scope?: "item";
    readonly required?: true;
    readonly repeat?: true;
    readonly unit?: "mm" | "pt" | "ratio";
    readonly min?: number;
    readonly max?: number;
    readonly default?: unknown;
    readonly values?: { readonly [value: string]: string };
    readonly itemLabel?: string;
    readonly of?: IPropDef;
    readonly props?: IPropDefs;
    readonly variants?: { readonly [marker: string]: { readonly label: string; readonly props: IPropDefs } };
}

export type IPropDefs = { readonly [key: string]: IPropDef };

/** A block type as plain data. */
export interface IBlockTypeEntry {
    readonly _hid: string;
    readonly label: string;
    readonly description?: string;
    readonly icon?: string;
    readonly targets: readonly Target[];
    readonly props: IPropDefs;
}

/** Block types by block `type`. */
export type IBlockRegistry = { readonly [type: string]: IBlockTypeEntry | undefined };
