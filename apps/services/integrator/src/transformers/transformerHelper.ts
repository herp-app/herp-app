import Fs from "fs";
import Path from "path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);

const funcPath = Path.join(__dirname, "..", "..", "configuration", "sync.cjs");

export async function valueFnc<T extends unknown>(functionName: string, value: T, value2?: T): Promise<T> {
    let output = value;
    if (Fs.statSync(funcPath)) {
        const { default: syncFunctions } = await import(funcPath);
        if (syncFunctions[functionName]) {
            output = syncFunctions[functionName](value, value2);
        }
    }

    return output;
}