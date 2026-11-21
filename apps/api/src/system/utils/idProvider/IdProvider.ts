import * as Mongoose from 'mongoose';
import { hidHex, toHid } from 'herp-types';

/**
 * @file HerpId is the api's hid class. It holds the type and the ObjectId of a hid. It reads a hid
 * string, or it mints a new id for a type. generateNewId and getSystemId mint hids with it.
 */

export default class HerpId {

    private _type: string;
    private _objectId: Mongoose.Types.ObjectId;
    private _value: string; // only for debugging reasons

    constructor(baseCollectionType: string, idGeneration?: string | number) {
        const [collectionType, objectIdHex] = baseCollectionType.split(".");
        let givenId = idGeneration;
        if (typeof idGeneration === "string" && idGeneration.split(".").length === 2) {
            givenId = hidHex(idGeneration);
        }

        this._objectId = new Mongoose.Types.ObjectId(givenId ? givenId : objectIdHex ? objectIdHex : undefined);
        this._type = collectionType;
        this._value = this.toString();
    }

    public toString(): string {
        return toHid(this._type, this._objectId.toHexString());
    }

    public getType(): string {
        return this._type;
    }

    public toHexString(): string {
        return this._objectId.toHexString();
    }

    public getTimestamp(): Date {
        return this._objectId.getTimestamp();
    }

}

export function generateNewId(baseCollectionType: string): HerpId {
    return new HerpId(baseCollectionType);
}

export function getSystemId(baseCollectionType: string, date: Date): HerpId {
    return new HerpId(baseCollectionType, date.getTime() / 1000);
}