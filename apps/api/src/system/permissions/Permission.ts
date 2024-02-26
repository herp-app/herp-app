import BaseCollection, { IValues } from "../fields/BaseCollection";
import { FieldPosition } from "../schemas/ISchema";
import PermissionSchema from "./PermissionSchema";


export interface IPermission extends IValues {
    label: string;
    type: "allow" | "disallow";
    schema: string;
    fields?: Array<FieldPosition>;
    filter?: string;
    actions: Array<string>;
}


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
    public readonly _values: IPermission;
    public get values(): IPermission {
        return this._values;
    }
    protected _schema: PermissionSchema;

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