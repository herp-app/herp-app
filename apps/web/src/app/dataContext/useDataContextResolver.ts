import { compact, get, has, isEqual, isString } from "lodash";
import { useMemo, useRef} from "react";
// import { getUntrackedObject } from "react-tracked";
import { FieldPath } from "../../components/menus/IMenu";
import { isOfType } from "../../utils/helper";
import { IValues } from "../IApp";
import { useDataContext } from "./DataContext";
import { IDataContextState } from "./IDataContext";
import Path from "path-browserify";
import PatternParser from "./patternParser/PatternParser";
import ContextPattern from "./patternParser/patterns/ContextPattern";
import TextPattern from "./patternParser/patterns/TextPattern";
import DatePattern from "./patternParser/patterns/DatePattern";

export function resolveContext(resolve: IValues, context: IDataContextState, currentPosition?: FieldPath): IValues {

    const valueResolver = (value: string) => {
        let output: unknown;

        const pattern = new PatternParser().parse(value);
        for (const patternItem of pattern) {
            switch (patternItem.constructor) {
                case ContextPattern:
                    let resolvedOutput: unknown;
                    let path = patternItem.parameters.path;
                    // If path is relative then use current position as starting point
                    if (path.startsWith(".")) {
                        path = Path.join(...(currentPosition ? currentPosition : ["/"]), patternItem.parameters.path);
                    }
                    const contextPath = Path.join(patternItem.parameters.contextKey, "values", ...path.split("/")).replaceAll("/", ".");

                    const resolvable = has(context.data, contextPath);
                    if (resolvable) {
                        const gotten = get(context.data, contextPath);

                        // skip empty arrays
                        if (Array.isArray(gotten) && gotten.length === 0) {
                            return;
                        }

                        if (Array.isArray(gotten)) {
                            resolvedOutput = compact(gotten);
                        } else {
                            resolvedOutput = gotten;
                        }
                    }

                    if (!resolvable) {
                        console.log("Fallback?", patternItem.parameters.fallback);
                        // use Fallback
                        if (patternItem.parameters.fallback.startsWith("error:")) {
                            throw new Error(patternItem.parameters.fallback.replace("error:", ""));
                        }
                        if (patternItem.parameters.fallback.startsWith("defaultValue:")) {
                            resolvedOutput = patternItem.parameters.fallback.replace("defaultValue:", "");
                        }
                    }

                    if (output !== undefined && isString(output)) {
                        output += resolvedOutput;
                    } else {
                        output = resolvedOutput;
                    }
                    break;

                case TextPattern:
                    // Empty text patterns can occur due to dataInput behavior.
                    // not enclosing in if sets output to string and this leads to all other patterns also added as strings and not as data
                    if (patternItem.parameters.text) {
                        if (output !== undefined && isString(output)) {
                            output += patternItem.parameters.text;
                        } else {
                            output = patternItem.parameters.text;
                        }
                    }
                    break;

                case DatePattern:
                    switch (patternItem.parameters.dateType) {
                        case "now":
                            output += new Date().toISOString();
                            break;
                        case "yesterday":
                            const yesterday = new Date();
                            yesterday.setDate(yesterday.getDate() - 1);
                            output += yesterday.toISOString();
                            break;
                        case "tomorrow":
                            const tomorrow = new Date();
                            tomorrow.setDate(tomorrow.getDate() + 1);
                            output += tomorrow.toISOString();
                            break;
                    }
                    break;

                default:
                    output += patternItem.parameters.default;
                    break;
            }
        }
        return output;
    }

    const runner = (value: unknown, fieldPath?: FieldPath): unknown => {
        const path = fieldPath ? fieldPath : [];
        
        // Multiple values
        if (Array.isArray(value)) {
            let output: Array<unknown> = [];
            for (const key in value) {
                output.push(runner(value[key], [...path, key]));
            };
            return output;
        }

        // Subdocument
        if (isOfType<IValues>(value, (val => typeof val === "object"))) {
            let output: Omit<IValues, "_hid"> = {};
            for (const [key, item] of Object.entries(value)) {
                output[key] = runner(item, [...path, key]);
            }

            return output;
        }

        // String Value to resolve
        if (typeof value === "string") {
            return valueResolver(value);
        }

        // Normal single value
        return value;
    };

    return runner(resolve) as IValues;
}

interface IResolverResult<T extends IValues> {
    resolved: T | undefined,
    error: string | undefined,
}

interface IResolveOptions {
    onChange?: (resolved: IValues | undefined) => void,
    currentPosition?: FieldPath,
}

export default function useDataContextResolver<T extends IValues = IValues>(resolve: IValues | undefined, options?: IResolveOptions): IResolverResult<T> {
    const contextData = useDataContext();
    const oldResolvedData = useRef<T>();

    const output = useMemo<IResolverResult<T>>(() => {
        let out: IResolverResult<T> = {
            resolved: oldResolvedData.current ? oldResolvedData.current : undefined,
            error: undefined,
        };

        if (!resolve) return out;


        // const context = getUntrackedObject(contextData);
        // if (!context) return out;

        try {
            const output = resolveContext(resolve, contextData, options?.currentPosition);
            if (output && !isEqual(output, oldResolvedData.current)) {
                out.resolved = output as T;
                out.error = undefined;
                oldResolvedData.current = output as T;
                if (options?.onChange) {
                    options.onChange(output as T);
                }
            }
        } catch (e: any) {
            out.error = e.message;
            out.resolved = undefined;
        }

        return out;
    } , [contextData, options, resolve]);
        

    return output
}