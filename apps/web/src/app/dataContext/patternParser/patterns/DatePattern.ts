import type { IPatternParameter } from "herp-types";
import Pattern from "../Pattern";


export default class DatePattern extends Pattern {
    static type = "date";
    static wrapperMatcher: RegExp = /date\((.*?)\)/g;
    static functionName: string = "date";

    override _parseParameters(paramString: string): IPatternParameter {
        this._parameters["dateType"] = paramString;
        return this._parameters;
    }
}