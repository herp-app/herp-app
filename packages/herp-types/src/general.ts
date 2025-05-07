export type HerpId = string | { _hid: string };

export interface IValues {
    // _hid: HerpId,
    [keys: string]: unknown;
}

export interface IData {
    _hid: HerpId,
    [keys: string]: unknown;
}

export type FieldPosition = string;
export type FieldPath = Array<FieldPosition>;

export default function Test () {

}