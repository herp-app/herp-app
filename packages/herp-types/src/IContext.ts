import type { ISchema, IUser, IValues } from "./types.js";

// CONTEXT
export interface IContextData {
    [key: string]: {
        values: IValues;
        schema: ISchema;
    };
};


export interface IContext extends IValues {
    owner: IUser;
    data: IContextData;
    root?: boolean;
    createdBy: IUser;
    createdAt: Date;
    updatedBy: IUser;
    updatedAt: Date;
}