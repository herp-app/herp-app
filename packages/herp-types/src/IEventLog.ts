import type { HerpId, IValues } from "./general.js";
import type { IBundle } from "./IBundle.js";

export interface IEventLog extends IValues {
    _hid: HerpId;
    type: "eventLog";
    name: string;
    action?: string;
    source: string[];
    payload?: {
        content: string;
        data?: unknown;
    };
    createdAt: Date;
}
