import type { HerpId, IValues } from "./general.js";
import type { IBundle } from "./IBundle.js";
import type { ISchema } from "./ISchema.js";

export interface IEntity extends IValues {
    _hid: HerpId;
    type: "entity";
    bundle: string | IBundle;
    name: string;
    label: string;
    description?: string;
    fields: ISchema;
    /** When false, the system does not inject the `tenant` reference field into
     *  this entity's content schema. Default (undefined or true): tenant-scoped. */
    tenantScoped?: boolean;
}
