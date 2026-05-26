import Fs from "node:fs";
import Path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { describe, it, expect } from "@jest/globals";
import { validateSyncTable } from "./validateSyncTable.js";

const here = Path.dirname(fileURLToPath(import.meta.url));
const examplesDir = Path.join(here, "..", "..", "examples");

describe("example yml configurations", () => {
    const files = Fs.readdirSync(examplesDir).filter((f) => /\.ya?ml$/i.test(f));

    it.each(files)("%s validates against the schema", (file) => {
        const raw = yaml.load(Fs.readFileSync(Path.join(examplesDir, file), "utf8"));
        expect(() => validateSyncTable(raw, file)).not.toThrow();
    });
});
