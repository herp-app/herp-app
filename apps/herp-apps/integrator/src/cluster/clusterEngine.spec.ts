import Fs from "node:fs";
import Path from "node:path";
import { fileURLToPath } from "node:url";
import type { IClusterRow, IClusterRules } from "./clusterEngine.js";
import { clusterKeyForLabel, clusterRows, SAMPLE_COUNT, UNCLASSIFIABLE_KEY } from "./clusterEngine.js";
import type { IClusterSource } from "./clusterRun.js";
import {
    clusterTaskPath,
    loadClusterRules,
    renderClusterCsv,
    toClusterRow,
    validateClusterRules,
} from "./clusterRun.js";

/**
 * The engine is generic — all domain vocabulary lives in the deployment's
 * configuration/cluster.cjs. These specs drive the engine with SPEC-LOCAL
 * fixture rules that mirror a small subset of the German domain rules, so the
 * documented mechanics (two-token generic keys, umlaut key folding, plural
 * stem merging, suggestion hooks) stay locked in CI without shipping domain
 * knowledge in src/.
 */

const UMLAUT_MAP: Record<string, string> = { "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss" };
const foldUmlauts = (value: string): string =>
    value.replace(/[äöüß]/g, (c) => UMLAUT_MAP[c] ?? c);

const FIXTURE_STOP_WORDS = new Set(["der", "die", "das", "dem", "den", "auf", "vor", "nicht", "und", "mit", "fuer"]);
const FIXTURE_UNIT_WORDS = new Set(["mm", "cm", "m", "stk"]);
const FIXTURE_TEXTILE_WORDS = new Set(["promodoro", "t-shirt", "shirt"]);

function fixtureNormalizeLabel(raw: string): string[] {
    const cleaned = raw
        .toLowerCase()
        .replace(/["%]+/g, " ")
        .replace(/\b\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm|m))?\b/g, " ")
        .replace(/\b\d+(?:[.,]\d+)?\s+(?:mm|cm|m2|m²|m|km\/h|kg|g|l|ml|stk|µ|my|%)\b/g, " ")
        .replace(/\b\d+(?:[.,]\d+)?(?:mm|cm|m2|m²|km\/h|kg|ml|stk|µ|my|%)\b/g, " ")
        .replace(/\b\d+(?:[.,]\d+)?\b/g, " ")
        .replace(/[(),.;:!?'`´«»„“”/\\+&*_=<>[\]{}|#§°]+/g, " ");

    return cleaned
        .split(/\s+/)
        .map((t) => t.replace(/^-+|-+$/g, ""))
        .filter((t) => t.length >= 2)
        .filter((t) => !FIXTURE_UNIT_WORDS.has(t))
        .filter((t) => !FIXTURE_STOP_WORDS.has(foldUmlauts(t)));
}

const fixtureRules: IClusterRules = {
    normalizeLabel: fixtureNormalizeLabel,
    genericKeyTokens: ["schild", "schilder", "aufkleber", "etikett", "folie"],
    pluralSuffixes: ["en", "er", "e", "n", "s"],
    foldKeyToken: foldUmlauts,
    suggestType: ({ key }) => {
        if (key.split(" ").some((t) => FIXTURE_TEXTILE_WORDS.has(t))) return "Textil (Vorschlag)";
        if (key.includes("aufkleber") || key.startsWith("klebe")) return "Aufkleber (Vorschlag)";
        if (key.includes("schild")) return "Schild (Vorschlag)";
        return "unbestimmt (manuell zuordnen)";
    },
};

let nextId = 1;

function row(overrides: Partial<IClusterRow> & { label: string | null }): IClusterRow {
    const id = nextId++;
    return {
        id,
        sourceKey: `750-${String(id).padStart(5, "0")}`,
        attributeA: null,
        attributeB: null,
        unit: "Stk",
        active: true,
        ...overrides,
    };
}

beforeEach(() => {
    nextId = 1;
});

describe("fixture normalizeLabel (mirrors the German domain rules)", () => {
    it("lowercases, strips dimensions, numbers and units", () => {
        expect(fixtureNormalizeLabel("Schild 20 km/h 50 cm")).toEqual(["schild"]);
        expect(fixtureNormalizeLabel("Hinweisschild 130x130 mm Alu")).toEqual([
            "hinweisschild",
            "alu",
        ]);
    });

    it("strips quote artifacts and placeholder markers", () => {
        expect(fixtureNormalizeLabel('"Schild ""Auf dem Werksgel.""')).toEqual([
            "schild",
            "werksgel",
        ]);
        expect(fixtureNormalizeLabel("%Datei%")).toEqual(["datei"]);
    });

    it("drops stop words but keeps umlaut spellings", () => {
        expect(fixtureNormalizeLabel("Nicht vor dem Tor parken")).toEqual(["tor", "parken"]);
        expect(fixtureNormalizeLabel("Kältemittel R134a")).toEqual(["kältemittel", "r134a"]);
    });

    it("keeps letter+digit brand tokens like 3m", () => {
        expect(fixtureNormalizeLabel("3M Folie transparent")).toEqual([
            "3m",
            "folie",
            "transparent",
        ]);
    });
});

describe("clusterRows", () => {
    it("clusters by first token and folds key-spelling variants via foldKeyToken", () => {
        const result = clusterRows(
            [
                row({ label: "Kältemittel Hinweis" }),
                row({ label: "Kältemittel Warnung" }),
                row({ label: "Kaeltemittel Hinweis R134a" }),
                row({ label: "Hinweisschild Ausgang" }),
            ],
            fixtureRules,
        );
        const kaelte = result.clusters.find((c) => c.key === "kaeltemittel");
        expect(kaelte?.count).toBe(3);
        // display label keeps the most frequent original spelling
        expect(kaelte?.label).toBe("kältemittel");
        expect(kaelte?.suggestedProductName).toBe("Kältemittel");
        expect(result.clusters.find((c) => c.key === "hinweisschild")?.count).toBe(1);
    });

    it("uses two-token keys under generic first tokens", () => {
        const result = clusterRows(
            [
                row({ label: "Schild Rettungsstelle" }),
                row({ label: "Schild Rettungsstelle Alu" }),
                row({ label: "Schild Rauchverbot" }),
                row({ label: "Schild Rauchverbot 50 cm" }),
            ],
            fixtureRules,
        );
        expect(result.clusters.map((c) => c.key).sort()).toEqual([
            "schild rauchverbot",
            "schild rettungsstelle",
        ]);
    });

    it("collapses single-member generic sub-clusters into the bare generic bucket", () => {
        const result = clusterRows(
            [
                row({ label: "Schild Rettungsstelle" }),
                row({ label: "Schild Rettungsstelle II" }),
                row({ label: "Schild Einmalig" }),
                row({ label: "Schild Anders" }),
            ],
            fixtureRules,
        );
        expect(result.clusters.find((c) => c.key === "schild rettungsstelle")?.count).toBe(2);
        expect(result.clusters.find((c) => c.key === "schild")?.count).toBe(2);
        expect(result.clusters.find((c) => c.key === "schild einmalig")).toBeUndefined();
    });

    it("merges suffixed keys into an existing stem cluster", () => {
        const result = clusterRows(
            [row({ label: "Typenschild Motor" }), row({ label: "Typenschilder Motoren Satz" })],
            fixtureRules,
        );
        expect(result.clusters).toHaveLength(1);
        expect(result.clusters[0].key).toBe("typenschild");
        expect(result.clusters[0].count).toBe(2);
    });

    it("does not invent stems: suffixed key without existing stem stays as-is", () => {
        const result = clusterRows([row({ label: "Motorhauben Ersatzteil" })], fixtureRules);
        expect(result.clusters[0].key).toBe("motorhauben");
    });

    it("counts active vs total including inactive rows", () => {
        const result = clusterRows(
            [
                row({ label: "Warnschild Batterie", active: true }),
                row({ label: "Warnschild Stapler", active: false }),
                row({ label: "Warnschild Laser", active: false }),
            ],
            fixtureRules,
        );
        const cluster = result.clusters[0];
        expect(cluster.count).toBe(3);
        expect(cluster.activeCount).toBe(1);
    });

    it("aggregates top attribute values and unit with counts, ignoring empty values", () => {
        const result = clusterRows(
            [
                row({
                    label: "Klebeschild Dachluke",
                    attributeA: "Weiß IP5701G",
                    attributeB: "130x130 mm",
                }),
                row({
                    label: "Klebeschild Notausstieg",
                    attributeA: "Weiß IP5701G",
                    attributeB: "130x130 mm",
                    unit: "m",
                }),
                row({
                    label: "Klebeschild Ausgang",
                    attributeA: "Weiß 3M 3690 schw. KR",
                    attributeB: "510x160 mm",
                }),
                row({ label: "Klebeschild leer", attributeA: null, attributeB: "" }),
            ],
            fixtureRules,
        );
        const cluster = result.clusters.find((c) => c.key === "klebeschild");
        expect(cluster?.topAttributeA).toEqual([
            { value: "Weiß IP5701G", count: 2 },
            { value: "Weiß 3M 3690 schw. KR", count: 1 },
        ]);
        expect(cluster?.topAttributeB).toEqual([
            { value: "130x130 mm", count: 2 },
            { value: "510x160 mm", count: 1 },
        ]);
        expect(cluster?.topUnit).toBe("Stk");
    });

    it("limits samples and keeps sourceKey + label pairs", () => {
        const rows = Array.from({ length: 5 }, (_, i) =>
            row({ label: `Hinweisschild Variante ${i}` }),
        );
        const result = clusterRows(rows, fixtureRules);
        const cluster = result.clusters[0];
        expect(cluster.samples).toHaveLength(SAMPLE_COUNT);
        expect(cluster.samples[0]).toEqual({
            sourceKey: "750-00001",
            label: "Hinweisschild Variante 0",
        });
    });

    it("delegates product type suggestions to the rules hook", () => {
        const result = clusterRows(
            [
                row({ label: "Hinweisschild Ausgang" }),
                row({ label: "Aufkleber Motorhaube" }),
                row({ label: "Aufkleber Motorhaube links" }),
                row({ label: "Promodoro T-Shirt schwarz L" }),
                row({ label: "Zahnrad gehärtet" }),
            ],
            fixtureRules,
        );
        const byKey = new Map(result.clusters.map((c) => [c.key, c]));
        expect(byKey.get("hinweisschild")?.suggestedProductType).toBe("Schild (Vorschlag)");
        expect(byKey.get("aufkleber motorhaube")?.suggestedProductType).toBe(
            "Aufkleber (Vorschlag)",
        );
        expect(byKey.get("promodoro")?.suggestedProductType).toBe("Textil (Vorschlag)");
        expect(byKey.get("zahnrad")?.suggestedProductType).toBe("unbestimmt (manuell zuordnen)");
    });

    it("falls back to engine defaults when optional rule hooks are absent", () => {
        const minimalRules: IClusterRules = {
            normalizeLabel: (label) =>
                label
                    .toLowerCase()
                    .split(/\s+/)
                    .filter((t) => t.length >= 2),
            genericKeyTokens: [],
        };
        const result = clusterRows(
            [row({ label: "Gehäuse Deckel" }), row({ label: "Gehäuse Boden" })],
            minimalRules,
        );
        // no foldKeyToken -> key keeps the original spelling
        expect(result.clusters[0].key).toBe("gehäuse");
        // no pluralSuffixes / suggest hooks -> capitalized label, empty type
        expect(result.clusters[0].suggestedProductName).toBe("Gehäuse");
        expect(result.clusters[0].suggestedProductType).toBe("");
    });

    it("collects rows without any usable keyword under the unclassifiable key", () => {
        const result = clusterRows(
            [row({ label: "%%" }), row({ label: null }), row({ label: "130x130 mm" })],
            fixtureRules,
        );
        expect(result.clusters).toHaveLength(1);
        expect(result.clusters[0].key).toBe(UNCLASSIFIABLE_KEY);
        expect(result.clusters[0].count).toBe(3);
    });

    it("sorts clusters by size and reports the single-member long tail", () => {
        const result = clusterRows(
            [
                row({ label: "Hinweisschild A" }),
                row({ label: "Hinweisschild B" }),
                row({ label: "Zahnrad Spezial" }),
            ],
            fixtureRules,
        );
        expect(result.totalRows).toBe(3);
        expect(result.clusters[0].key).toBe("hinweisschild");
        expect(result.singleMemberClusters).toBe(1);
    });
});

describe("clusterKeyForLabel", () => {
    it("computes the same per-row keys clusterRows assigns", () => {
        // generic first token -> two-token key; compound stays one token;
        // umlauts folded in the key
        expect(clusterKeyForLabel("Schild Alu 130x130 mm", fixtureRules)).toBe("schild alu");
        expect(clusterKeyForLabel("Hinweisschild Türöffner", fixtureRules)).toBe("hinweisschild");
        expect(clusterKeyForLabel("Schübe Spezial", fixtureRules)).toBe("schuebe");
        expect(clusterKeyForLabel("42 %", fixtureRules)).toBe(UNCLASSIFIABLE_KEY);
    });

    it("matches the key clusterRows files the same label under (non-collapsed clusters)", () => {
        // Two members: the two-token generic cluster survives the merge pass.
        // (A SINGLE-member "<generic> x" cluster would collapse into the bare
        // generic bucket — the documented divergence per-row keys cannot see.)
        const label = "Schild Aluminium eloxiert";
        const row = (id: number): IClusterRow => ({
            id,
            sourceKey: `A-${id}`,
            label,
            attributeA: null,
            attributeB: null,
            unit: null,
            active: true,
        });
        const result = clusterRows([row(1), row(2)], fixtureRules);
        expect(result.clusters[0].key).toBe(clusterKeyForLabel(label, fixtureRules));
        expect(clusterKeyForLabel(label, fixtureRules)).toBe("schild aluminium");
    });
});

describe("renderClusterCsv", () => {
    it("renders one row per cluster with rule-provided attribute labels and escapes cells", () => {
        const result = clusterRows(
            [
                row({
                    label: 'Hinweisschild "Vorsicht, heiß"',
                    attributeA: "Weiß IP5701G + Laminat IP2810-101",
                }),
                row({ label: "Hinweisschild Ausgang" }),
            ],
            fixtureRules,
        );
        const csv = renderClusterCsv(result, {
            attributeALabel: "topMaterials",
            attributeBLabel: "topSizes",
        });
        const lines = csv.trimEnd().split("\n");
        expect(lines).toHaveLength(2);
        expect(lines[0]).toBe(
            "clusterKey,label,count,activeCount,inactiveCount,suggestedProductName," +
                "suggestedProductType,topMaterials,topSizes,topUnit,samples",
        );
        expect(lines[1].startsWith("hinweisschild,hinweisschild,2,2,0,Hinweisschild,")).toBe(true);
        // the samples cell contains commas/quotes -> must be quoted and doubled
        expect(lines[1]).toContain('""Vorsicht, heiß""');
    });

    it("uses generic attribute headers when the rules provide no labels", () => {
        const result = clusterRows([row({ label: "Hinweisschild Ausgang" })], fixtureRules);
        expect(renderClusterCsv(result).split("\n")[0]).toContain("topAttributeA,topAttributeB");
    });
});

describe("toClusterRow", () => {
    const source: IClusterSource = {
        serviceName: "TestDb",
        query: "SELECT FIRST %limit% SKIP %skip% * FROM V_TEST ORDER BY ID",
        columns: {
            id: "ID",
            sourceKey: "KEY",
            label: "NAME",
            attributeA: "MAT",
            unit: "UNIT",
            activeFlag: "ACTIVE",
        },
        activeValue: "J",
    };

    it("maps the rules-declared source columns onto the generic row shape", () => {
        expect(
            toClusterRow(
                { ID: 7, KEY: "A-7", NAME: "Testschild", MAT: "Alu", UNIT: "Stk", ACTIVE: "j " },
                source,
            ),
        ).toEqual({
            id: 7,
            sourceKey: "A-7",
            label: "Testschild",
            attributeA: "Alu",
            attributeB: null,
            unit: "Stk",
            active: true,
        });
    });

    it("treats non-matching and missing active flags as inactive", () => {
        expect(toClusterRow({ ID: 1, KEY: "A", NAME: "X", ACTIVE: "N" }, source).active).toBe(false);
        expect(toClusterRow({ ID: 2, KEY: "B", NAME: "Y", ACTIVE: null }, source).active).toBe(false);
    });

    it("counts every row as active when no activeFlag column is declared", () => {
        const noFlag: IClusterSource = {
            ...source,
            columns: { id: "ID", sourceKey: "KEY", label: "NAME" },
            activeValue: undefined,
        };
        expect(toClusterRow({ ID: 3, KEY: "C", NAME: "Z" }, noFlag).active).toBe(true);
    });
});

describe("loadClusterRules / validateClusterRules", () => {
    const validModule = (): Record<string, unknown> => ({
        normalizeLabel: (label: string) => label.split(" "),
        genericKeyTokens: [],
        task: { name: "clusterThings", label: "Cluster things (dry run)", reportBaseName: "thing-clusters" },
        source: {
            serviceName: "TestDb",
            query: "SELECT FIRST %limit% SKIP %skip% * FROM V_TEST",
            columns: { id: "ID", sourceKey: "KEY", label: "NAME" },
        },
    });

    it("returns undefined when the rules file does not exist (task path skips gracefully)", () => {
        const missing = Path.join(
            Path.dirname(fileURLToPath(import.meta.url)),
            "does-not-exist.cluster.cjs",
        );
        expect(loadClusterRules(missing)).toBeUndefined();
    });

    it("accepts a minimal valid module", () => {
        expect(() => validateClusterRules(validModule(), "cluster.cjs")).not.toThrow();
    });

    it("rejects invalid shapes with an error naming the file", () => {
        expect(() => validateClusterRules("nope", "configuration/cluster.cjs")).toThrow(
            /Invalid cluster rules in configuration\/cluster\.cjs/,
        );
        expect(() =>
            validateClusterRules({ ...validModule(), normalizeLabel: undefined }, "cluster.cjs"),
        ).toThrow(/normalizeLabel/);
        expect(() =>
            validateClusterRules({ ...validModule(), genericKeyTokens: [42] }, "cluster.cjs"),
        ).toThrow(/genericKeyTokens/);
        expect(() =>
            validateClusterRules({ ...validModule(), task: undefined }, "cluster.cjs"),
        ).toThrow(/"task" must be an object/);
        expect(() =>
            validateClusterRules(
                { ...validModule(), task: { name: "Not a camelCase name", label: "x", reportBaseName: "y" } },
                "cluster.cjs",
            ),
        ).toThrow(/task\.name/);
        expect(() =>
            validateClusterRules(
                { ...validModule(), task: { name: "clusterThings", label: " ", reportBaseName: "y" } },
                "cluster.cjs",
            ),
        ).toThrow(/task\.label/);
        expect(() =>
            validateClusterRules(
                { ...validModule(), task: { name: "clusterThings", label: "x", reportBaseName: "../evil" } },
                "cluster.cjs",
            ),
        ).toThrow(/task\.reportBaseName/);
        const withFlag = validModule();
        (withFlag.source as Record<string, unknown> & { columns: Record<string, unknown> }).columns
            .activeFlag = "ACTIVE";
        expect(() => validateClusterRules(withFlag, "cluster.cjs")).toThrow(/activeValue/);
        expect(() =>
            validateClusterRules(
                { ...validModule(), source: { serviceName: "X", query: "no placeholders", columns: { id: "a", sourceKey: "b", label: "c" } } },
                "cluster.cjs",
            ),
        ).toThrow(/%limit%/);
    });

    it("derives the kebab-case task route from the rules-declared task name", () => {
        expect(clusterTaskPath("clusterThings")).toBe("/sync/cluster-things");
        expect(clusterTaskPath("clusterAllMyRows")).toBe("/sync/cluster-all-my-rows");
        expect(clusterTaskPath("cluster")).toBe("/sync/cluster");
    });
});

/**
 * Integration guard for the machine-local domain rules: configuration/ is
 * deliberately unversioned (deployment provides it, like sync.cjs — see
 * src/validation/configuration.spec.ts). On a machine that has cluster.cjs
 * this spec loads it through the real loader and asserts the shape; a
 * checkout without it passes vacuously.
 */
describe("configuration/cluster.cjs (integration, vacuous without the file)", () => {
    const here = Path.dirname(fileURLToPath(import.meta.url));
    const rulesPath = Path.join(here, "..", "..", "configuration", "cluster.cjs");
    const exists = Fs.existsSync(rulesPath);

    it("skips gracefully when no domain rules are present", () => {
        expect(typeof exists).toBe("boolean");
    });

    if (!exists) return;

    it("loads cleanly through loadClusterRules and has the expected shape", () => {
        const rules = loadClusterRules(rulesPath);
        expect(rules).toBeDefined();
        if (!rules) return;
        expect(typeof rules.normalizeLabel).toBe("function");
        expect(rules.genericKeyTokens.length).toBeGreaterThan(0);
        // task identity (validated shape) drives task registration and report naming
        expect(rules.task.name).toMatch(/^[a-z][A-Za-z0-9]*$/);
        expect(rules.task.label.trim().length).toBeGreaterThan(0);
        expect(rules.task.reportBaseName).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
        expect(clusterTaskPath(rules.task.name).startsWith("/sync/")).toBe(true);
        expect(rules.source.serviceName.length).toBeGreaterThan(0);
        expect(rules.source.query).toContain("%limit%");
        expect(rules.source.query).toContain("%skip%");
        expect(typeof rules.source.columns.label).toBe("string");
        // the tokenizer must return string tokens for an arbitrary label
        const tokens = rules.normalizeLabel("Sample Label 42");
        expect(Array.isArray(tokens)).toBe(true);
        expect(tokens.every((t) => typeof t === "string")).toBe(true);
    });
});
