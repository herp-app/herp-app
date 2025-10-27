import type { IPatternParameter } from "herp-types";
import Pattern from "../Pattern";


export default class DependingPattern extends Pattern {
    static type = "depending";
    static wrapperMatcher: RegExp = /d\((.*?)\)/g;
    static functionName: string = "d";

    override _parseParameters(paramString: string): IPatternParameter {
        
        const [contextKey, path] = paramString.split(";");
        this._parameters["contextKey"] = contextKey;
        this._parameters["path"] = path;
        return this._parameters;
    }
}