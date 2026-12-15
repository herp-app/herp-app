import {
    describeMountPath,
    formatMountProblem,
    mountChildPlaceOf,
    mountNodeKindOf,
    mountsToText,
    parseMountsText,
    usableMounts,
    validateMounts,
    type IMountProblem,
} from "./mountTree.js";
import type { IMountConfig } from "../types.js";

/**
 * @file Specs of the folder tree as the app settings hold it: the `mounts` JSON text is parsed into
 * the tree the resolver reads, every node is checked (malformed = error, incomplete or misplaced =
 * warning), the app keeps only the nodes without a problem, and the tree goes back into the same
 * text. App and widget share this module.
 */

const ASSET_TYPE = "AssetType.6b0000000000000000000121";

/** A tree with every node kind in a valid place. */
const VALID: Array<IMountConfig> = [
    {
        name: "byTenant",
        label: "Mandanten",
        entity: "system__tenants",
        recordLabel: "{{context(record:/title)}}",
        tenantScope: true,
        children: [
            {
                entity: "crm__order",
                label: "Bestellungen",
                filter: { fields: { customer: { $eq: "{{context(parent:/_hid)}}" } } },
                recordLabel: "{{context(record:/orderNo)}}",
                listLimit: 50,
                sort: { orderDate: -1, orderNo: 1 },
                children: [
                    { reference: "positions", label: "Position {{index}}", children: [{ asset: "printFiles", label: "Druckdateien", assetType: ASSET_TYPE, multiple: true }] },
                    { items: "parts", children: [{ asset: "image", multiple: false }] },
                    { dynamicAssets: "specificationValues", schemaSource: { referenceField: "product", schemaField: "productAttributes" } },
                ],
            },
        ],
    },
    {
        name: "products",
        label: "Produkte",
        children: [
            {
                list: ["A632", { item: "A644" }],
                children: [{ name: "{{context(list:/item)}}", entity: { bundle: "masterdata", entity: "products" } }],
            },
        ],
    },
];

const SORT_ERROR = "\"sort\" must name at least one field, each with 1 (ascending) or -1 (descending)";

function messages(problems: ReadonlyArray<IMountProblem>): Array<string> {
    return problems.map((problem) => problem.message);
}

describe("mountNodeKindOf", () => {
    it("tells the kind by the key that is set, even while its value is still empty", () => {
        expect(mountNodeKindOf({ entity: "" })).toBe("entity");
        expect(mountNodeKindOf({ reference: "positions" })).toBe("reference");
        expect(mountNodeKindOf({ items: "parts" })).toBe("items");
        expect(mountNodeKindOf({ asset: "" })).toBe("asset");
        expect(mountNodeKindOf({ dynamicAssets: "values" })).toBe("dynamicAssets");
        expect(mountNodeKindOf({ list: [] })).toBe("loop");
        expect(mountNodeKindOf({ name: "plain", children: [] })).toBe("static");
    });
});

describe("parseMountsText", () => {
    it("reads an empty setting as no folders", () => {
        for (const text of [undefined, null, "", "   \n"]) {
            expect(parseMountsText(text)).toEqual({ mounts: [], problems: [] });
        }
    });

    it("reads a JSON list of folders as it is", () => {
        const parsed = parseMountsText(JSON.stringify(VALID));
        expect(parsed.mounts).toEqual(VALID);
        expect(parsed.problems).toEqual([]);
        expect(parsed.syntaxError).toBeUndefined();
    });

    it("takes the folders out of a pasted object that holds them as `mounts`", () => {
        const parsed = parseMountsText(JSON.stringify({ id: "webdav", listLimit: 200, mounts: VALID }));
        expect(parsed.mounts).toEqual(VALID);
        expect(parsed.syntaxError).toBeUndefined();
    });

    it("names the JSON error and uses no folder of a broken text", () => {
        const parsed = parseMountsText("[{\"name\": \"a\",}]");
        expect(parsed.mounts).toEqual([]);
        expect(parsed.syntaxError?.message).toBe("The text is no valid JSON: {error}");
        expect(parsed.syntaxError?.replace?.["{error}"]).toBeTruthy();
    });

    it("reads one pasted folder as a list of one", () => {
        const parsed = parseMountsText(JSON.stringify(VALID[1]));
        expect(parsed.mounts).toEqual([VALID[1]]);
        expect(parsed.problems).toEqual([]);
        expect(parsed.syntaxError).toBeUndefined();
    });

    it("refuses JSON that is neither folders nor a folder", () => {
        for (const text of ["42", "\"text\"", "null", "true"]) {
            const parsed = parseMountsText(text);
            expect(parsed.mounts).toEqual([]);
            expect(parsed.syntaxError?.message).toBe("The folders must be a JSON list");
        }
    });
});

describe("validateMounts", () => {
    it("finds nothing wrong in a tree with every kind in its place", () => {
        expect(validateMounts(VALID)).toEqual([]);
    });

    it("refuses a node that is no object", () => {
        expect(validateMounts([{ name: "a", children: ["x"] }])).toEqual([
            { path: [0, 0], severity: "error", message: "A folder must be a JSON object" },
        ]);
    });

    it("refuses a key no folder has, so a typo does not go unnoticed", () => {
        expect(validateMounts([{ name: "a", entity: "crm__order", recordlabel: "x" }])).toEqual([
            { path: [0], severity: "error", message: "\"{key}\" is not a setting of a folder", replace: { "{key}": "recordlabel" } },
        ]);
    });

    it("refuses values of the wrong type", () => {
        const problems = validateMounts([
            {
                name: "a",
                entity: "crm__order",
                label: 3,
                filter: "status = open",
                sort: { orderNo: "desc" },
                listLimit: 0,
                tenantScope: "yes",
                children: [{ asset: "files", multiple: 1 }, { dynamicAssets: "values", schemaSource: { referenceField: "product" } }],
            },
            { name: "b", children: {} },
            { name: "c", entity: { bundle: "crm" } },
            { name: "d", children: [{ list: "A632" }] },
            { name: "e", entity: "crm__order", sort: {} },
            { name: "f", entity: "crm__order", sort: ["orderNo"] },
        ]);
        expect(problems).toEqual([
            { path: [0], severity: "error", message: "\"{key}\" must be a text", replace: { "{key}": "label" } },
            { path: [0], severity: "error", message: "\"filter\" must be a JSON object" },
            { path: [0], severity: "error", message: SORT_ERROR },
            { path: [0], severity: "error", message: "\"listLimit\" must be a whole number above 0" },
            { path: [0], severity: "error", message: "\"{key}\" must be true or false", replace: { "{key}": "tenantScope" } },
            { path: [0, 0], severity: "error", message: "\"{key}\" must be true or false", replace: { "{key}": "multiple" } },
            { path: [0, 1], severity: "error", message: "\"schemaSource\" needs referenceField and schemaField as texts" },
            { path: [1], severity: "error", message: "\"children\" must be a list of folders" },
            { path: [2], severity: "error", message: "\"entity\" must be a text like bundle__entity" },
            { path: [3, 0], severity: "error", message: "\"list\" must be a list of texts or objects" },
            { path: [4], severity: "error", message: SORT_ERROR },
            { path: [5], severity: "error", message: SORT_ERROR },
        ]);
    });

    it("refuses a node of two kinds", () => {
        expect(validateMounts([{ name: "a", entity: "crm__order", children: [{ asset: "files", reference: "positions" }] }])).toEqual([
            { path: [0, 0], severity: "error", message: "A folder can only be of one kind, not {kinds}", replace: { "{kinds}": "asset, reference" } },
        ]);
    });

    it("warns about what is incomplete", () => {
        const problems = validateMounts([
            { label: "Without name", entity: "crm__order" },
            { name: "empty" },
            {
                name: "a",
                children: [
                    {},
                    { label: "x", entity: "" },
                    { label: "y", entity: "order" },
                    { entity: "crm__order" },
                    { name: "orders", entity: "crm__order", children: [{ reference: "" }, { dynamicAssets: "values" }] },
                ],
            },
        ]);
        expect(problems).toEqual([
            { path: [0], severity: "warning", message: "A folder at the top needs a name" },
            { path: [1], severity: "warning", message: "A folder at the top needs subfolders or an entity" },
            { path: [2, 0], severity: "warning", message: "A folder needs a name or a label" },
            { path: [2, 1], severity: "warning", message: "Choose an entity" },
            { path: [2, 2], severity: "warning", message: "\"entity\" must be a text like bundle__entity" },
            { path: [2, 3], severity: "warning", message: "A folder needs a name or a label" },
            { path: [2, 4, 0], severity: "warning", message: "Choose a field" },
            { path: [2, 4, 1], severity: "warning", message: "Name the schema source of the dynamic assets" },
        ]);
    });

    it("warns about a node in a place where the resolver cannot use it", () => {
        const problems = validateMounts([
            { name: "a", asset: "files" },
            { name: "b", list: ["x"], children: [{ name: "x", entity: "crm__order" }] },
            {
                name: "c",
                children: [{ reference: "positions" }],
            },
            {
                name: "d",
                entity: "crm__order",
                children: [
                    // A plain folder below a record groups again: what is below it is outside a record.
                    { name: "plain", children: [{ name: "orders", entity: "crm__order" }, { asset: "files" }] },
                    { asset: "files", children: [{ name: "inside", entity: "crm__order" }] },
                ],
            },
        ]);
        expect(problems).toEqual([
            { path: [0], severity: "warning", message: "This folder needs a record above it" },
            { path: [1], severity: "warning", message: "A loop cannot be a folder at the top" },
            { path: [2, 0], severity: "warning", message: "This folder needs a record above it" },
            { path: [3, 0, 1], severity: "warning", message: "This folder needs a record above it" },
            { path: [3, 1, 0], severity: "warning", message: "An asset folder holds files, not folders" },
        ]);
    });

    it("checks the templates of a loop in the place of the loop", () => {
        const problems = validateMounts([
            { name: "a", children: [{ list: ["x"], children: [{ asset: "files" }] }] },
            { name: "b", entity: "crm__order", children: [{ list: ["x"], children: [{ asset: "files" }] }] },
        ]);
        expect(problems).toEqual([
            { path: [0, 0, 0], severity: "warning", message: "This folder needs a record above it" },
        ]);
    });
});

describe("usableMounts", () => {
    it("drops every node with a problem together with what is below it, and keeps the rest", () => {
        const mounts: Array<IMountConfig> = [
            {
                name: "a",
                entity: "crm__order",
                children: [
                    { reference: "", children: [{ asset: "files" }] },
                    { asset: "files", label: "Dateien" },
                ],
            },
            // Without the name a mount needs: the editor can write it while the folder is new.
            { label: "no name", entity: "crm__order" } as IMountConfig,
            { name: "c", entity: "crm__customer" },
        ];
        const before = JSON.stringify(mounts);
        const problems = validateMounts(mounts);

        expect(usableMounts(mounts, problems)).toEqual([
            { name: "a", entity: "crm__order", children: [{ asset: "files", label: "Dateien" }] },
            { name: "c", entity: "crm__customer" },
        ]);
        expect(JSON.stringify(mounts)).toBe(before);
    });

    it("keeps a tree without problems as it is", () => {
        expect(usableMounts(VALID, [])).toEqual(VALID);
    });
});

describe("mountsToText", () => {
    it("writes the tree as indented JSON, and no folders as no value", () => {
        expect(mountsToText([])).toBeNull();
        const text = mountsToText(VALID);
        expect(text).toBe(JSON.stringify(VALID, null, 2));
        expect(parseMountsText(text).mounts).toEqual(VALID);
    });
});

describe("describeMountPath and formatMountProblem", () => {
    it("names a node by the labels of the folders down to it", () => {
        expect(describeMountPath(VALID, [0, 0, 0, 0])).toBe("Mandanten › Bestellungen › Position {{index}} › Druckdateien");
        expect(describeMountPath(VALID, [0, 0, 2])).toBe("Mandanten › Bestellungen › specificationValues");
        expect(describeMountPath(VALID, [1, 0])).toBe("Produkte › Loop");
    });

    it("lets the caller name a node without a name, for its translation", () => {
        expect(describeMountPath(VALID, [1, 0], (kind) => `<${kind}>`)).toBe("Produkte › <loop>");
        expect(describeMountPath([{ name: "a", entity: "crm__order", children: [{ reference: "" }] }], [0, 0], (kind) => `<${kind}>`)).toBe("a › <reference>");
    });

    it("writes a problem as one line for the log, with its replacements filled in", () => {
        const mounts = [{ name: "a", label: "Aufträge", entity: "crm__order", recordlabel: "x" }];
        const [problem] = validateMounts(mounts);
        expect(formatMountProblem(mounts, problem)).toBe("Aufträge: \"recordlabel\" is not a setting of a folder");
    });
});

describe("mountChildPlaceOf", () => {
    it("tells where the children of a node sit", () => {
        expect(mountChildPlaceOf(VALID, [])).toBe("top");
        expect(mountChildPlaceOf(VALID, [0])).toBe("record");
        expect(mountChildPlaceOf(VALID, [0, 0, 0])).toBe("record");
        expect(mountChildPlaceOf(VALID, [0, 0, 0, 0])).toBe("files");
        expect(mountChildPlaceOf(VALID, [1])).toBe("outside");
        expect(mountChildPlaceOf(VALID, [1, 0])).toBe("outside");
        expect(mountChildPlaceOf(VALID, [0, 0, 1])).toBe("record");
    });
});
