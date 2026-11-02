import type { IUser } from "./IUser.js";
import type { HerpId, IValues } from "./general.js";
import type { ISchema } from "./ISchema.js";

/**
 * @file Shared data-context contracts: the context state the web and api resolve expressions
 * against, its content entries, patterns, and the presentation mode a host publishes.
 */

/** How the enclosing host presents its record: a display reads it, a form edits
 *  or creates it. Published into the data context as `presentation`. */
export type PresentationMode = "read" | "edit" | "create";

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