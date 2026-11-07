import type { IAssetType as IAssetTypeBase, IAssetTypeAllowed, IAssetTypeVersioning, IAssetViewer, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import AssetTypeSchema from "./AssetTypeSchema.js";

/** @file The AssetType configuration class: the definition of a file purpose that Asset records are typed by. */

export interface IAssetType extends OverrideKeys<IAssetTypeBase, {
    bundle: string | Hid<"Bundle">;
}> {}

/**
 * The definition of a file purpose (print file, website image, GPX track …):
 * accepted extensions, author-defined metadata fields, viewer binding and
 * preview app. Persisted as a yml configuration; file instances are
 * Asset content records typed by this definition.
 */
export default class AssetType extends BaseCollection {

    declare protected _schema: AssetTypeSchema;
    declare protected _values: IAssetType;
    public get values(): IAssetType {
        return this._values;
    }


    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly allowed: IAssetTypeAllowed;
    public readonly viewer?: IAssetViewer;


    constructor(values: IAssetType, schema: AssetTypeSchema) {
        super(values, schema);

        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = String(this.values.name);
        this.label = String(this.values.label);
        this.description = String(this.values.description ?? "");
        this.allowed = (this.values.allowed ?? { extensions: [] }) as IAssetTypeAllowed;
        this.viewer = this.values.viewer as IAssetViewer | undefined;
    }


    public get schema(): AssetTypeSchema {
        return this._schema;
    }

    /**
     * Upload gate: does a filename (and optionally a mime type) pass this
     * type's `allowed` configuration? Extensions compare case-insensitive
     * and dot-less; an empty extension list accepts nothing.
     */
    public accepts(filename: string, mimeType?: string): boolean {
        const extension = filename.split(".").pop()?.toLowerCase() ?? "";
        if (!extension || !this.allowed.extensions.map((e) => e.toLowerCase()).includes(extension)) {
            return false;
        }
        if (mimeType && this.allowed.mimeTypes?.length) {
            return this.allowed.mimeTypes.includes(mimeType);
        }
        return true;
    }

    /**
     * Version policy with defaults resolved: lastN 10, squash window 10min.
     * `full` keeps everything; `none` retains no versions at all.
     */
    public versioningPolicy(): Required<Pick<IAssetTypeVersioning, "mode" | "keep" | "squashWindowMinutes">> & Pick<IAssetTypeVersioning, "maxAgeDays"> {
        const configured = (this.values.versioning ?? {}) as IAssetTypeVersioning;
        return {
            mode: configured.mode ?? "lastN",
            keep: configured.keep ?? 10,
            squashWindowMinutes: configured.squashWindowMinutes ?? 10,
            maxAgeDays: configured.maxAgeDays,
        };
    }

    cloneValues(): IAssetType {
        return super.cloneValues() as IAssetType;
    }
}
