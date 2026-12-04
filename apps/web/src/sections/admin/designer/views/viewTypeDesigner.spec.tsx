/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { IView, ViewTypeKey } from "herp-types";
import { VIEW_TYPE_KEYS } from "herp-types";
import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import type { IViewTypeDesigner, IViewTypeReference } from "./viewTypeDesigner";
import {
    VIEW_TYPE_DESIGNERS,
    VIEW_TYPE_DESIGNER_KEYS,
    designerViewTypeKeyOf,
    viewTypeLabelOf,
    viewTypePreviewSwaps,
    viewTypeReferenceLocations,
} from "./viewTypeDesigner";

/**
 * @file Tests of the view type registry of the designer. Every view type of herp-types has an
 * entry, the entries are in the order of the tiles and every entry has what the designer reads.
 * It also checks the helpers that find the view type of a view and that list the reference paths,
 * the places the preview swaps, also the ones inside a list or an object, and the shared switches
 * a view type hides.
 * The last block reads the files of the registry from disk and checks what they import
 * (Node types for this file only).
 */

const LABELS: Record<ViewTypeKey, string> = {
    table: "Table",
    kanban: "Kanban",
    cardList: "Card List",
    listDetail: "List and detail",
    planner: "Planner",
    calendar: "Calendar",
};

/** A view with the given view type block. Only the block counts for the registry. */
function viewOf(viewType: Record<string, unknown> | undefined): IView {
    return { viewType } as unknown as IView;
}

describe("VIEW_TYPE_DESIGNERS", () => {
    it("has an entry for every view type of herp-types and no other", () => {
        expect([...VIEW_TYPE_DESIGNER_KEYS].sort()).toEqual([...VIEW_TYPE_KEYS].sort());
        expect(Object.keys(VIEW_TYPE_DESIGNERS)).toEqual([...VIEW_TYPE_DESIGNER_KEYS]);
    });

    it("keeps the order of the tiles", () => {
        expect(VIEW_TYPE_DESIGNER_KEYS).toEqual(["table", "kanban", "cardList", "listDetail", "planner", "calendar"]);
    });

    it.each(Object.entries(LABELS) as Array<[ViewTypeKey, string]>)("names %s %s", (key, label) => {
        expect(VIEW_TYPE_DESIGNERS[key].label).toBe(label);
    });

    it.each([...VIEW_TYPE_KEYS])("gives %s a tile text, a picture and a normalize", (key) => {
        const entry = VIEW_TYPE_DESIGNERS[key];

        expect(entry.description.length).toBeGreaterThan(0);
        expect(typeof entry.normalize).toBe("function");
        const { container } = render(<svg><entry.Schematic /></svg>);
        expect(container.querySelectorAll("rect").length).toBeGreaterThan(0);
    });

    it("gives every view type its own tile text", () => {
        const descriptions = VIEW_TYPE_KEYS.map((key) => VIEW_TYPE_DESIGNERS[key].description);

        expect(new Set(descriptions).size).toBe(VIEW_TYPE_KEYS.length);
    });

    it("names the action list of every view type", () => {
        const lists = VIEW_TYPE_KEYS.map((key) => [key, VIEW_TYPE_DESIGNERS[key].actionLists.map((list) => [list.key, list.title])]);

        expect(lists).toEqual([
            ["table", [["rowActions", "Row actions"]]],
            ["kanban", [["itemActions", "Item actions"]]],
            ["cardList", [["itemActions", "Item actions"]]],
            ["listDetail", [["itemActions", "Item actions"]]],
            ["planner", [["itemActions", "Item actions"]]],
            ["calendar", [["itemActions", "Item actions"]]],
        ]);
    });

    it("has the header switch only for the table", () => {
        const switches = VIEW_TYPE_KEYS.map((key) => [key, (VIEW_TYPE_DESIGNERS[key].settingSwitches ?? []).map((item) => [item.key, item.label])]);

        expect(switches).toEqual([
            ["table", [["hideHeader", "Header"]]],
            ["kanban", []],
            ["cardList", []],
            ["listDetail", []],
            ["planner", []],
            ["calendar", []],
        ]);
    });

    it("hides the shared switches sorting and pagination only for the planner and the calendar", () => {
        const hidden = VIEW_TYPE_KEYS.map((key) => [key, VIEW_TYPE_DESIGNERS[key].hiddenSharedSwitches ?? []]);

        expect(hidden).toEqual([
            ["table", []],
            ["kanban", []],
            ["cardList", []],
            ["listDetail", []],
            ["planner", ["disableSorting", "disablePagination"]],
            ["calendar", ["disableSorting", "disablePagination"]],
        ]);
    });

    it("takes only the flags of the four shared switches as hidden switches", () => {
        // tsc checks this test. A flag of one view type is no shared switch.
        const hidden: NonNullable<IViewTypeDesigner<"planner">["hiddenSharedSwitches"]> = [
            "disableFilter", "disableSorting", "disablePagination", "disableBulkOperations",
            // @ts-expect-error The header switch belongs to the table.
            "hideHeader",
        ];

        expect(hidden.length).toBe(5);
    });
});

describe("designerViewTypeKeyOf", () => {
    it.each([...VIEW_TYPE_KEYS])("finds %s", (key) => {
        expect(designerViewTypeKeyOf(viewOf({ [key]: {} }))).toBe(key);
    });

    it("finds no view type for a new view", () => {
        expect(designerViewTypeKeyOf(viewOf(undefined))).toBeUndefined();
        expect(designerViewTypeKeyOf(viewOf({}))).toBeUndefined();
        expect(designerViewTypeKeyOf(undefined)).toBeUndefined();
    });

    it("skips an empty entry, the hid of the block and a key that is no view type", () => {
        expect(designerViewTypeKeyOf(viewOf({ table: undefined, kanban: null, _hid: "ViewType.1", noViewType: {} }))).toBeUndefined();
        expect(designerViewTypeKeyOf(viewOf({ table: null, _hid: "ViewType.1", cardList: {} }))).toBe("cardList");
    });

    // A view should hold one view type. When it holds more, the order of the registry decides.
    it("takes the order of the registry when a view holds more than one view type", () => {
        expect(designerViewTypeKeyOf(viewOf({ listDetail: {}, cardList: {}, kanban: {}, table: {} }))).toBe("table");
        expect(designerViewTypeKeyOf(viewOf({ listDetail: {}, cardList: {}, kanban: {} }))).toBe("kanban");
        expect(designerViewTypeKeyOf(viewOf({ listDetail: {}, cardList: {} }))).toBe("cardList");
    });
});

describe("viewTypeLabelOf", () => {
    it.each(Object.entries(LABELS) as Array<[ViewTypeKey, string]>)("gives the label of a %s view", (key, label) => {
        expect(viewTypeLabelOf(viewOf({ [key]: {} }))).toBe(label);
    });

    it("gives no label for a view without a view type", () => {
        expect(viewTypeLabelOf(viewOf({}))).toBeUndefined();
        expect(viewTypeLabelOf(viewOf(undefined))).toBeUndefined();
    });
});

describe("viewTypeReferenceLocations", () => {
    it("puts every reference of an entry below viewType.<key> and marks it to flatten", () => {
        const expected = VIEW_TYPE_DESIGNER_KEYS.flatMap((key) => VIEW_TYPE_DESIGNERS[key].references.map((reference) => ({
            path: `viewType.${key}.${reference.path}`,
            refType: reference.refType,
            flatten: true,
        })));

        expect(viewTypeReferenceLocations()).toEqual(expected);
        expect(expected.length).toBe(33);
    });

    it("hands on only path, refType and flatten", () => {
        for (const location of viewTypeReferenceLocations()) {
            expect(Object.keys(location).sort()).toEqual(["flatten", "path", "refType"]);
        }
    });
});

describe("viewTypePreviewSwaps", () => {
    it("lists the menus the preview swaps, lists and single ones", () => {
        expect(viewTypePreviewSwaps("menu")).toEqual([
            { viewType: "table", parents: [], key: "rowActions", list: true },
            { viewType: "kanban", parents: [], key: "itemActions", list: true },
            { viewType: "cardList", parents: [], key: "itemActions", list: true },
            { viewType: "listDetail", parents: [], key: "detailAction", list: false },
            { viewType: "listDetail", parents: [], key: "itemActions", list: true },
            { viewType: "planner", parents: [], key: "itemActions", list: true },
            { viewType: "calendar", parents: [], key: "createAction", list: false },
            { viewType: "calendar", parents: [], key: "itemActions", list: true },
        ]);
    });

    it("lists the displays the preview loads, the kanban card display is not one of them", () => {
        expect(viewTypePreviewSwaps("display")).toEqual([
            { viewType: "cardList", parents: [], key: "display", list: false },
            { viewType: "listDetail", parents: [], key: "display", list: false },
            { viewType: "planner", parents: [], key: "cardDisplay", list: false },
            { viewType: "calendar", parents: [], key: "display", list: false },
        ]);
    });

    it("lists the fields the preview swaps, the ones of the planner and the calendar", () => {
        const capacities = { key: "capacities", list: true };
        const fromEntity = [capacities, { key: "limit", list: false }, { key: "fromEntity", list: false }];

        expect(viewTypePreviewSwaps("field")).toEqual([
            { viewType: "planner", parents: [], key: "dateField", list: false },
            { viewType: "planner", parents: [], key: "rankField", list: false },
            { viewType: "planner", parents: [], key: "pinField", list: false },
            { viewType: "planner", parents: [], key: "groupField", list: false },
            { viewType: "planner", parents: [capacities], key: "sumField", list: false },
            { viewType: "planner", parents: fromEntity, key: "dateField", list: false },
            { viewType: "planner", parents: fromEntity, key: "valueField", list: false },
            { viewType: "calendar", parents: [{ key: "time", list: false }, { key: "range", list: false }], key: "field", list: false },
            { viewType: "calendar", parents: [{ key: "time", list: false }, { key: "fields", list: false }], key: "start", list: false },
            { viewType: "calendar", parents: [{ key: "time", list: false }, { key: "fields", list: false }], key: "end", list: false },
            { viewType: "calendar", parents: [{ key: "time", list: false }, { key: "fields", list: false }], key: "allDay", list: false },
            { viewType: "calendar", parents: [{ key: "color", list: false }], key: "field", list: false },
        ]);
    });

    it("lists the entities the preview loads, the limit entity of a capacity", () => {
        expect(viewTypePreviewSwaps("entity")).toEqual([
            {
                viewType: "planner",
                parents: [{ key: "capacities", list: true }, { key: "limit", list: false }, { key: "fromEntity", list: false }],
                key: "entity",
                list: false,
            },
        ]);
    });

    it("lists the edit forms the preview loads, the ones of the planner and the calendar", () => {
        // The planner and the calendar show the record rail only with a loaded form. The kanban form stays a hid.
        expect(viewTypePreviewSwaps("form")).toEqual([
            { viewType: "planner", parents: [], key: "editForm", list: false },
            { viewType: "calendar", parents: [], key: "editForm", list: false },
        ]);
    });

    it("lists nothing for a type the preview does not swap", () => {
        expect(viewTypePreviewSwaps("layout")).toEqual([]);
    });

    it("marks only menus, displays, fields, entities and forms for the preview", () => {
        const marked = VIEW_TYPE_DESIGNER_KEYS.flatMap((key) => VIEW_TYPE_DESIGNERS[key].references.filter((reference) => reference.swapInPreview));

        expect(marked.length).toBe(27);
        expect(marked.filter((reference) => !["menu", "display", "field", "entity", "form"].includes(reference.refType))).toEqual([]);
    });

    it("takes the preview mark only on a menu, a display, a field, an entity and a form", () => {
        // tsc checks this test. The mark on a layout is a type error.
        const references: IViewTypeReference[] = [
            { path: "display", refType: "display", swapInPreview: true },
            { path: "itemActions[]", refType: "menu", swapInPreview: true },
            { path: "columns[].field", refType: "field", swapInPreview: true },
            { path: "sources[].entity", refType: "entity", swapInPreview: true },
            { path: "editForm", refType: "form", swapInPreview: true },
            { path: "layout", refType: "layout" },
            // @ts-expect-error The preview loads no layout.
            { path: "layout", refType: "layout", swapInPreview: true },
        ];

        expect(references.length).toBe(7);
    });
});

// A calendar keeps its displays and menus inside its list of sources. No view type of today has
// such a reference, so the tests add some to the table for the time of one test.
describe("viewTypePreviewSwaps of a reference below the top level", () => {
    const table = VIEW_TYPE_DESIGNERS.table;
    const references = table.references;

    function swapsOf(refType: "menu" | "display", extra: IViewTypeReference[]) {
        table.references = [...references, ...extra];
        return viewTypePreviewSwaps(refType).filter((swap) => swap.viewType === "table" && swap.key !== "rowActions");
    }

    afterEach(() => {
        table.references = references;
    });

    it("gives the list on the way to a display as a parent", () => {
        expect(swapsOf("display", [{ path: "sources[].display", refType: "display", swapInPreview: true }])).toEqual([
            { viewType: "table", parents: [{ key: "sources", list: true }], key: "display", list: false },
        ]);
    });

    it("gives the objects on the way to a display as parents", () => {
        expect(swapsOf("display", [{ path: "resource.lanes.display", refType: "display", swapInPreview: true }])).toEqual([
            { viewType: "table", parents: [{ key: "resource", list: false }, { key: "lanes", list: false }], key: "display", list: false },
        ]);
    });

    it("gives a list of menus inside a list and a single menu inside a list", () => {
        expect(swapsOf("menu", [
            { path: "sources[].itemActions[]", refType: "menu", swapInPreview: true },
            { path: "sources[].createAction", refType: "menu", swapInPreview: true },
        ])).toEqual([
            { viewType: "table", parents: [{ key: "sources", list: true }], key: "itemActions", list: true },
            { viewType: "table", parents: [{ key: "sources", list: true }], key: "createAction", list: false },
        ]);
    });

    it("leaves out a reference below the top level that has no mark", () => {
        expect(swapsOf("display", [{ path: "sources[].display", refType: "display" }])).toEqual([]);
    });
});

// Vitest runs in the app folder.
const VIEWS_FOLDER = "src/sections/admin/designer/views";

/** The registry and the entry file of every view type, as paths below the views folder. */
function registryFiles(): string[] {
    const entries = readdirSync(join(process.cwd(), VIEWS_FOLDER, "viewTypes")).filter((file) => file.endsWith("ViewType.tsx"));
    return ["viewTypeDesigner.ts", ...entries.sort().map((file) => `viewTypes/${file}`)];
}

/** The modules a file imports at runtime. An `import type` is gone after the build. */
function runtimeImportsOf(file: string): string[] {
    const source = readFileSync(join(process.cwd(), VIEWS_FOLDER, file), "utf-8");
    return [...source.matchAll(/^import\s+(?!type\s)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((match) => match[1]);
}

// references.ts imports the registry. The editors and the kanban field factory import references.ts.
// So one of them in a file of the registry closes an import circle. Only these imports are safe.
const SAFE_IMPORTS = [/^herp-types$/, /^lodash$/, /\/utils\/helper$/, /^\.\/viewTypes\/\w+ViewType$/];

describe("the files of the view type registry", () => {
    it("are the registry and one entry file per view type", () => {
        expect(registryFiles()).toEqual([
            "viewTypeDesigner.ts",
            ...[...VIEW_TYPE_KEYS].sort().map((key) => `viewTypes/${key}ViewType.tsx`),
        ]);
    });

    it.each(registryFiles())("%s imports no editor and nothing of the save store", (file) => {
        const imports = runtimeImportsOf(file);

        expect(imports.length).toBeGreaterThan(0);
        expect(imports.filter((path) => !SAFE_IMPORTS.some((safe) => safe.test(path)))).toEqual([]);
    });
});
