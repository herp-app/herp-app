export type HerpId = string | { _hid: string };

export interface IValues {
    _hid: HerpId,
    /** The document's label as the API resolved it from the entity's
     *  `defaultReferenceLabel` template (read-only; absent when the entity has
     *  no template). Clients prefer it over their own label heuristic. */
    _label?: string,
    [keys: string]: unknown;
}

export type FieldPosition = string;
export type FieldPath = Array<FieldPosition>;
