import { IValues } from "herp-types";
import { getHidData } from "../utils.js";
import HerpConnect from "../HerpConnect.js";


export default class BaseCollection<T extends IValues> {

    public readonly _hid: string;
    private _values: T;
    private _bundle: string;
    private _entity: string;
    private _connector: HerpConnect;

    constructor(connector: HerpConnect, hid: string, initialValues: T) {
        this._connector = connector;
        const {bundle, entity} = getHidData(hid);

        this._hid = hid;
        this._values = initialValues;
        this._bundle = bundle;
        this._entity = entity;
    }

    get bundle() {
        return this._bundle;
    }

    get entity() {
        return this._entity;
    }

    get hid() {
        return this._hid;
    }

    get values(): T {
        return this._values;
    }

    set values(values: Partial<T>) {
        this._values = {
            ...this._values,
            ...values,
        }
    }

    public async load() {
        if (this._hid) {
            this.values = await this._connector.content.getRaw<T>(this._hid);
        }
    }

    public async save() {
        if (this.values) {
            this.values = await this._connector.content.updateRaw<T>(this._hid, this.values);
        }
    }

    public async delete() {
        this.values = await this._connector.content.deleteRaw<T>(this._hid);
    }


}