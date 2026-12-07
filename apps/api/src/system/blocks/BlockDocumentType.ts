import type { IBlockTypeEntry } from "herp-blocks";
import type { Hid } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import BaseCollection from "../fields/BaseCollection.js";
import type BlockDocumentTypeSchema from "./BlockDocumentTypeSchema.js";

/**
 * @file A document type of the block system as a record (`BlockDocumentType`): what one renderer
 * of an app draws. It names the app, what the renderer can do, and the block types it draws with
 * their property descriptors. The record is built from the block registration on the app record
 * and is never stored by itself (see BlockDocumentTypeService).
 */

export interface IBlockDocumentType extends IValues {
    type: "blockDocumentType";
    /** The bundle of the app. */
    bundle: string | Hid<"Bundle">;
    /** `<app name>/<name>`, for example `pdf.herp.app/document`. */
    name: string;
    label: string;
    description?: string;
    /** The app whose renderer draws documents of this type. */
    app: string | Hid<"App">;
    /** What the renderer can do beyond drawing its blocks, see CAPABILITIES in herp-blocks. */
    capabilities: Array<string>;
    /** The block types the renderer draws, by block `type`, as the app describes them. */
    blocks: Record<string, IBlockTypeEntry>;
}

export default class BlockDocumentType extends BaseCollection {

    declare protected _schema: BlockDocumentTypeSchema;
    declare protected _values: IBlockDocumentType;
    public get values(): IBlockDocumentType {
        return this._values;
    }

    public readonly name: string;
    public readonly label: string;
    public readonly bundle: string;
    public readonly app: string;
    public readonly capabilities: Array<string>;

    constructor(values: IBlockDocumentType, schema: BlockDocumentTypeSchema) {
        super(values, schema);

        this.name = this.values.name;
        this.label = this.values.label;
        this.bundle = String(this.values.bundle ?? "");
        this.app = String(this.values.app ?? "");
        this.capabilities = this.values.capabilities ?? [];
    }

    public get schema(): BlockDocumentTypeSchema {
        return this._schema;
    }

    cloneValues(): IBlockDocumentType {
        return super.cloneValues() as IBlockDocumentType;
    }
}
