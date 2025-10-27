import type { IPatternParameter } from "herp-types";
import Pattern from "../Pattern";

export default class ContextPattern extends Pattern {
    static type = "context";
    static wrapperMatcher: RegExp = /context\((.*?)\)/g;
    static functionName: string = "context";

    override _parseParameters(paramString: string): IPatternParameter {
        const [context, fallback] = paramString.split(",");
        const [contextKey, path] = context.split(":");
        this._parameters["contextKey"] = contextKey;
        this._parameters["path"] = path;
        this._parameters["fallback"] = fallback;
        return this._parameters;
    }
}