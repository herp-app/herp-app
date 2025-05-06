import { IUser } from "./dataTypes";
import { HerpId, IValues } from "./general";
import { ISchema } from "./ISchema";

export interface IContentContext {
    values: IValues;
    schema: ISchema;
}

export interface IDataContextState {
    
    // Context to load from ids. This context is mainly free to use inside the app due to generic key.
    _hid: HerpId;
    owner: IUser;
    data: IDataContextData;
    root: boolean;
}

export interface IDataContextData {
    [key: string]: IContentContext;
};

export interface IPatternParameter {[key: string]: string};

export interface IPattern<P extends IPatternParameter = IPatternParameter> {
    type: string;
    functionName: string;
    parameters: P,
};