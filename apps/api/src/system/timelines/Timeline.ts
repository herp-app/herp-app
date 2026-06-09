import type { IEntity } from "../entities/Entity.js";
import type { ITimeline as ITimelineBase, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";
import BaseCollection from "../fields/BaseCollection.js";
import TimelineSchema from "./TimelineSchema.js";

/**
 * API-side timeline config: references are stored as hids (the herp-types base
 * uses the populated form). Mirrors the IDisplay convention.
 */
export interface ITimeline extends OverrideKeys<ITimelineBase, {
    bundle: string | Hid<"Bundle">;
    target: string | Hid<"Entity"> | IEntity;
    actions?: Array<Hid<"Menu">>;
}> {}


/**
 * A timeline configuration document (placed into a slot by hid, like
 * LayoutEmbedded). Aggregation of the actual feed is done by TimelineService.
 */
export default class Timeline extends BaseCollection {

    declare protected _schema: TimelineSchema;
    declare protected _values: ITimeline;
    public get values(): ITimeline {
        return this._values;
    }

    public readonly name: string;
    public readonly bundle: Hid<"Bundle">;
    public readonly label: string;
    public readonly description: string;
    public readonly target: Hid<"Entity">;

    constructor(values: ITimeline, schema: TimelineSchema) {
        super(values, schema);
        this.bundle = String(this.values.bundle ?? "") as Hid<"Bundle">;
        this.name = this.values.name;
        this.label = this.values.label;
        this.description = this.values.description;
        this.target = String(this.values.target ?? "") as Hid<"Entity">;
    }

    public get schema(): TimelineSchema {
        return this._schema;
    }

    cloneValues(): ITimeline {
        return super.cloneValues() as ITimeline;
    }
}
