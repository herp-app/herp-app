import { ISchema } from "../../components/fields/ISchema";
import IUser from "../../components/user/IUser";
import { HerpId, IValues } from "../IApp";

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