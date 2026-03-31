import type { FieldPath, IDataContextState, IValues } from "herp-types";
import { compact, get, has, isEqual } from "lodash";
import { useMemo, useRef} from "react";
import { isOfType } from "../../utils/helper";
import { useDataContext } from "./DataContext";
import Path from "path-browserify";
import { resolve as resolveTemplate } from "herp-expressions";
import type { ResolverContext } from "herp-expressions";

export function resolveContext(resolveValues: IValues, context: IDataContextState, currentPosition?: FieldPath): IValues {

    const resolverContext: ResolverContext = {
        resolvePath(contextKey: string, path: string): unknown {
            // If path is relative then use current position as starting point
            if (path.startsWith(".")) {
                path = Path.join(...(currentPosition ? currentPosition : ["/"]), path);
            }
            const contextPath = Path.join(contextKey, "values", ...path.split("/")).replaceAll("/", ".");

            if (!has(context.data, contextPath)) {
                return undefined;
            }

            const gotten = get(context.data, contextPath);

            // skip empty arrays
            if (Array.isArray(gotten) && gotten.length === 0) {
                return undefined;
            }

            if (Array.isArray(gotten)) {
                return compact(gotten);
            }

            return gotten;
        },
    };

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
            return resolveTemplate(value, resolverContext);
        }

        // Normal single value
        return value;
    };

    return runner(resolveValues) as IValues;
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
