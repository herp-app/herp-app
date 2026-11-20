import type { ExpressionType } from "herp-expressions";
import type { IValues } from "./general.js";

/**
 * @file Contracts of bindings: a `keyValue` field whose keys name a field inside a sibling
 * structure (a list of blocks or documents, or a single block) and whose values are expressions
 * the consumer resolves later. The key format lives in `herp-types/utils` (`parseBindingKey`,
 * `bindingKeyOf`); the core's bindings input widget edits such a field with this configuration.
 */

/** Where one binding points inside the target structure. */
export interface IBindingTarget {
    /** The unit's stable item id (`Item.…`), when the unit is addressed by id. */
    itemId?: string;
    /** The unit's position, one index per list level (outermost first), when addressed by position. */
    indices?: Array<number>;
    /** Dot path inside the unit — block key first for a block unit (`size.width`). */
    path: string;
}

/**
 * The picker scope of a bindings widget, as a configuration document holds it: context key names
 * instead of the RegExps of `IDataInputScope`. It narrows the scope the form already sets.
 */
export interface IBindingsPickerScope {
    /** Context keys the picker offers (exact names, e.g. `hostContext`); all when empty. */
    contextKeys?: Array<string>;
    /** Context keys the picker hides (exact names). */
    excludeContextKeys?: Array<string>;
    /** Pill types the picker offers; all the field allows when empty. */
    pillTypes?: Array<ExpressionType>;
}

/** Configuration of the core bindings input widget (`keyValue` fields). */
export interface IBindingsInputConfiguration extends IValues {
    hideLabel?: boolean;
    /**
     * The sibling field that holds the target structure, as a dot path of field keys from the
     * bindings field's own document: `steps` (a list of blocks), `step` (a single block) or
     * `calculationBlocks.blocks` (a list inside the items of a list). The items of the last list
     * on that path are the units a binding addresses.
     */
    targetField?: string;
    /**
     * The fields inside a unit that may be bound, as dot paths (block key first for blocks): an
     * entry admits the field itself and everything below it (`print` admits every field of the
     * `print` block). Every leaf field when empty.
     */
    bindableFields?: Array<string>;
    /** The scope the expression picker offers. */
    dataInputScope?: IBindingsPickerScope;
}
