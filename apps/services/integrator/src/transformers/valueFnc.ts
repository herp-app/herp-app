import Fs from "fs";
import Path from "path";
import { fileURLToPath } from "node:url";

export type ValueFnMap = Record<string, (...args: unknown[]) => unknown>;

/**
 * Single resolver for user-supplied `valueFnc` blocks in YAML.
 *
 * Replaces the previous mix of `sync.cjs` / `sync.js` loads scattered across
 * transformers. Loads once, caches the module, returns the value unchanged
 * when no module or no matching function is registered.
 */
export class ValueFunctions {
    private cache?: ValueFnMap;
    private warned = new Set<string>();

    constructor(private filePaths: string[]) {}

    /**
     * Factory: build a default resolver scanning the well-known
     * `configuration/sync.cjs` / `configuration/sync.js` next to the running
     * service. `extraPaths` may pre-pend custom locations (used by tests).
     */
    static fromDefaults(extraPaths: string[] = []): ValueFunctions {
        const __filename = fileURLToPath(import.meta.url);
        const __dirname = Path.dirname(__filename);
        const baseDir = Path.join(__dirname, "..", "..", "configuration");
        return new ValueFunctions([
            ...extraPaths,
            Path.join(baseDir, "sync.cjs"),
            Path.join(baseDir, "sync.js"),
        ]);
    }

    /** Test-only: build a resolver from an inline registry. */
    static fromObject(map: ValueFnMap): ValueFunctions {
        const inst = new ValueFunctions([]);
        inst.cache = map;
        return inst;
    }

    private async load(): Promise<ValueFnMap> {
        if (this.cache) return this.cache;
        for (const candidate of this.filePaths) {
            try {
                if (!Fs.existsSync(candidate)) continue;
                const mod = (await import(candidate)) as { default?: ValueFnMap } & ValueFnMap;
                this.cache = (mod as any).default ?? (mod as any);
                return this.cache!;
            } catch (e) {
                console.warn(`ValueFunctions: failed to load ${candidate}:`, (e as Error).message);
            }
        }
        this.cache = {};
        return this.cache;
    }

    async apply<T>(functionName: string | undefined, value: T, ...rest: unknown[]): Promise<T> {
        if (!functionName) return value;
        const map = await this.load();
        const fn = map[functionName];
        if (!fn) {
            if (!this.warned.has(functionName)) {
                console.warn(`ValueFunctions: unknown function "${functionName}"`);
                this.warned.add(functionName);
            }
            return value;
        }
        return fn(value, ...rest) as T;
    }

    /** Whether a function with the given name is registered. */
    async has(functionName: string | undefined): Promise<boolean> {
        if (!functionName) return false;
        const map = await this.load();
        return typeof map[functionName] === "function";
    }
}
