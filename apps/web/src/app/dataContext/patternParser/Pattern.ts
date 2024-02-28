
export interface IPatternParameter {[key: string]: string};

export interface IPattern<P extends IPatternParameter = IPatternParameter> {
    type: string;
    functionName: string;
    parameters: P,
};

export default abstract class Pattern {
    static type: string;
    static wrapperMatcher: RegExp = /\{\{default\((.*?)\)\}\}/;
    static functionName: string = "default";

    protected _parameters: IPatternParameter = {};

    get parameters(): IPatternParameter {
        return this._parameters;
    }

    constructor( match: string) {
        const paramString = this._removeWrapper(match);
        this._parseParameters(paramString);
    }

    protected _removeWrapper(paramString: string): string {
        return paramString.replace(`${Object.getPrototypeOf(this).constructor.functionName}(`, "").replace(/\)/, "");
    }

    protected _parseParameters(paramString: string): IPatternParameter {
        this._parameters["default"] = paramString;
        return this._parameters;
    }

    public getSerialized(): IPattern {
        return {
            type: Object.getPrototypeOf(this).constructor.type,
            functionName: Object.getPrototypeOf(this).constructor.functionName,
            parameters: this.parameters,
        }
    }



}