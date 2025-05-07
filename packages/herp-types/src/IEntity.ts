import { HerpId, IValues } from "./general";
import { IBundle } from "./IBundle";
import { ISchema } from "./ISchema";

export interface IEntity extends IValues {
    _hid: HerpId;
    type: "entity";
    bundle: string | IBundle;
    name: string;
    label: string;
    description?: string;
    fields: ISchema;
}
