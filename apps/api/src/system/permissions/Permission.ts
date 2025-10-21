import type { IPermission as IPermissionBase } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import PermissionSchema from "./PermissionSchema.js";


export interface IPermission extends OverrideKeys<IPermissionBase, {
}> {}



/**
 * A bundle that contains data and the schema
 *
 * @export
 * @class Bundle
 * @extends {BaseCollection}
 */
export default class Permission extends BaseCollection {
    public readonly label: IPermission["label"];
    public readonly schemaName: IPermission["schema"];
    public readonly fields: IPermission["fields"];
    public readonly actions: IPermission["actions"];
    declare public readonly _values: IPermission;
    public get values(): IPermission {
        return this._values;
    }
    declare protected _schema: PermissionSchema;

    constructor(values: IPermission, schema: PermissionSchema) {
        super(values, schema);
        this.label = this.values.label;
        this.schemaName = this.values.schema;
        this.fields = this.values.fields ? this.values.fields : [];
        this.actions = this.values.actions ? this.values.actions : [];
    }

    public get schema(): PermissionSchema {
        return this._schema;
    }

    getValuesSave(): IPermission {
        return super.getValuesSave() as IPermission;
    }
}