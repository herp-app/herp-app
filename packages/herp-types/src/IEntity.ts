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
    /** Canonical view for a single document of this entity, used by menu-less
     *  deep-links (e.g. opening a notification's source content). Prefer
     *  `defaultMenu` (full navigation context); fall back to `defaultDisplay`
     *  (rendered in a synthetic tab). If neither is set, the first Display
     *  registered for the entity is used. Stored as a hid. */
    defaultMenu?: string;
    defaultDisplay?: string;
}
