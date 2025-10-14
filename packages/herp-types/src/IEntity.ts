import { HerpId, IValues } from "./general.js";
import { IBundle } from "./IBundle.js";
import { ISchema } from "./ISchema.js";

export interface IEntity extends IValues {
    _hid: HerpId;
    type: "entity";
    bundle: string | IBundle;
    name: string;
    label: string;
    description?: string;
    fields: ISchema;
}
