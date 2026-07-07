import type { IField, IFieldOptions } from "../IFields.js";
import type { Hid } from "../Hid.js";

export interface IFieldAssetOptions extends IFieldOptions {

}


/**
 * A file slot on an entity: a single-value reference to an Asset of a given
 * AssetType. Stored value = an Asset hid — it rides the normal
 * reference-resolution machinery. Many files = `FieldMultiple` with
 * `items: asset` (the standard repeated-field mechanism), not a flag here.
 */
export interface IFieldAsset extends IField<IFieldAssetOptions> {
    fieldType: "asset";
    /** Which AssetType this slot accepts. */
    assetType: Hid<"AssetType">;
}
