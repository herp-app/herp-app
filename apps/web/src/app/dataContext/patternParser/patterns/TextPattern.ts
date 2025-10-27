import type { IPatternParameter } from "herp-types";
import Pattern from "../Pattern";

export default class TextPattern extends Pattern {
    static type = "text";
    static wrapperMatcher: RegExp = /[^)]*?(?=\()/g;
    static functionName: string = "";

    override _parseParameters(paramString: string): IPatternParameter {
        this._parameters["text"] = paramString;
        return this._parameters;
    }
}