import { FieldPath, ISchema, IValues } from "./types";
// USER
export interface IUser extends IValues {
    _hid: string;
    realName: string;
    username: string;
    email: string;
    password: string;
    language: string;
    roles: Array<string>;
    avatar?: string;
}


// CONTEXT
export interface IContextData {
    [key: string]: {
        values: IValues;
        schema: ISchema;
    };
};