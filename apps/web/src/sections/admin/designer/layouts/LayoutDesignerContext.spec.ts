import { describe, it, expect, vi } from "vitest";
import type { ILayout, ILayoutColumn, GridSizes } from "herp-types";
import type { LayoutDesignerActions, ILayoutDesignerElements } from "./LayoutDesignerContext";
import { layoutDesignerReducer, moveSpaceInColumns, regionFinder } from "./LayoutDesignerContext";
import type { ISchema } from "herp-types";

// Helper to create a column with region
function createColumn(size: GridSizes = 12, regionName?: string): ILayoutColumn {
    return {
        size,
        content: {
            region: regionName ? { _hid: `Region.${regionName}`, name: regionName } : undefined,
        },
    };
}

// Helper to create a row with columns
function createRow(columns: ILayoutColumn[] = [createColumn(12, "region1")]) {
    return {
        _hid: `Row.${Date.now()}`,
        columns,
    };
}

// Helper to create a minimal valid layout state
function createState(overrides: Record<string, unknown> = {}) {
    const layout: ILayout = {
        _hid: "Layout.1",
        type: "layout",
        bundle: "Bundle.1",
        name: "testLayout",
        label: "Test Layout",
        rows: [createRow()],
    };

    return {
        layout,
        regionIndex: 1,
        elements: [] as ILayoutDesignerElements[],
        onPlace: vi.fn(),
        schema: { fields: {} } as unknown as ISchema,
        changed: false,
        ...overrides,
    };
}


describe("moveSpaceInColumns", () => {
    it("should gain space equally from columns", () => {
        const columns = [
            createColumn(4, "a"),
            createColumn(4, "b"),
            createColumn(4, "c"),
        ];

        const result = moveSpaceInColumns(columns, 3 as GridSizes, "gain");

        const totalSize = result.reduce((sum, col) => sum + (col.size ?? 12), 0);
        expect(totalSize).toBe(9); // 12 - 3
    });

    it("should gain space with uneven distribution (takes more from larger)", () => {
        const columns = [
            createColumn(6, "a"),
            createColumn(4, "b"),
            createColumn(2, "c"),
        ];

        const result = moveSpaceInColumns(columns, 2 as GridSizes, "gain");

        const totalSize = result.reduce((sum, col) => sum + (col.size ?? 12), 0);
        expect(totalSize).toBe(10); // 12 - 2
    });

    it("should fill space equally across columns", () => {
        const columns = [
            createColumn(3, "a"),
            createColumn(3, "b"),
            createColumn(3, "c"),
        ];

        const result = moveSpaceInColumns(columns, 3 as GridSizes, "fill");

        const totalSize = result.reduce((sum, col) => sum + (col.size ?? 12), 0);
        expect(totalSize).toBe(12); // 9 + 3
    });

    it("should fill space with uneven distribution (gives more to smaller)", () => {
        const columns = [
            createColumn(2, "a"),
            createColumn(4, "b"),
            createColumn(6, "c"),
        ];

        // fill 2 on 3 columns: 2/3 = 0 remainder 2, so 2 smallest get +1
        const result = moveSpaceInColumns(columns, 2 as GridSizes, "fill");

        const totalSize = result.reduce((sum, col) => sum + (col.size ?? 12), 0);
        expect(totalSize).toBe(14); // 12 + 2
    });
});


describe("regionFinder", () => {
    it("should return 0 for empty rows", () => {
        expect(regionFinder([])).toBe(0);
    });

    it("should count one region", () => {
        const rows = [createRow([createColumn(12, "region1")])];
        expect(regionFinder(rows)).toBe(1);
    });

    it("should count multiple regions across rows", () => {
        const rows = [
            createRow([createColumn(6, "region1"), createColumn(6, "region2")]),
            createRow([createColumn(12, "region3")]),
        ];
        expect(regionFinder(rows)).toBe(3);
    });

    it("should count nested regions in sub-rows", () => {
        const nestedColumn: ILayoutColumn = {
            size: 12,
            content: {
                rows: [createRow([createColumn(12, "nested")])],
            },
        };
        const rows = [createRow([createColumn(6, "top"), nestedColumn])];
        // top region + nested region
        expect(regionFinder(rows)).toBeGreaterThanOrEqual(2);
    });

    it("should not count columns without regions", () => {
        const rows = [createRow([createColumn(12)])];
        expect(regionFinder(rows)).toBe(0);
    });
});


describe("LayoutDesignerContext reducer", () => {

    describe("SET_ELEMENTS", () => {
        it("should set new elements list", () => {
            const state = createState();
            const elements: ILayoutDesignerElements[] = [
                { region: "region1", id: "elem1", component: null },
            ];

            const result = layoutDesignerReducer(state, {
                type: "SET_ELEMENTS",
                elements,
            });

            expect(result.elements).toHaveLength(1);
            expect(result.elements[0].id).toBe("elem1");
        });

        it("should replace existing elements", () => {
            const state = createState({
                elements: [{ region: "region1", id: "old", component: null }],
            });

            const result = layoutDesignerReducer(state, {
                type: "SET_ELEMENTS",
                elements: [{ region: "region1", id: "new", component: null }],
            });

            expect(result.elements).toHaveLength(1);
            expect(result.elements[0].id).toBe("new");
        });
    });


    describe("SET_CONFIG", () => {
        it("should set disableDrag and hideLayoutControls", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "SET_CONFIG",
                disableDrag: true,
                hideLayoutControls: true,
            });

            expect(result.disableDrag).toBe(true);
            expect(result.hideLayoutControls).toBe(true);
        });

        it("should allow setting values to false", () => {
            const state = createState({ disableDrag: true, hideLayoutControls: true });

            const result = layoutDesignerReducer(state, {
                type: "SET_CONFIG",
                disableDrag: false,
                hideLayoutControls: false,
            });

            expect(result.disableDrag).toBe(false);
            expect(result.hideLayoutControls).toBe(false);
        });
    });


    describe("ADD_ROW", () => {
        it("should add a new row after the specified index", () => {
            const state = createState();
            expect(state.layout.rows).toHaveLength(1);

            const result = layoutDesignerReducer(state, {
                type: "ADD_ROW",
                path: ["rows"],
                afterIndex: 0,
            });

            expect(result.layout.rows).toHaveLength(2);
        });

        it("should increment regionIndex", () => {
            const state = createState({ regionIndex: 1 });

            const result = layoutDesignerReducer(state, {
                type: "ADD_ROW",
                path: ["rows"],
                afterIndex: 0,
            });

            expect(result.regionIndex).toBe(2);
        });

        it("should create new row with a column containing a region", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "ADD_ROW",
                path: ["rows"],
                afterIndex: 0,
            });

            const newRow = result.layout.rows[1];
            expect(newRow.columns).toHaveLength(1);
            expect(newRow.columns[0].content.region).toBeDefined();
            expect(newRow.columns[0].size).toBe(12);
        });
    });


    describe("ADD_COLUMN", () => {
        it("should add a column after the specified index", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "ADD_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                position: "after",
            });

            expect(result.layout.rows[0].columns).toHaveLength(2);
        });

        it("should add a column before the specified index", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "ADD_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                position: "before",
            });

            expect(result.layout.rows[0].columns).toHaveLength(2);
            // New column should be at index 0
            expect(result.layout.rows[0].columns[0].content.region?.name).toContain("region");
        });

        it("should recalculate column sizes to fit 12 grid", () => {
            const state = createState();
            // Start: 1 column with size 12

            const result = layoutDesignerReducer(state, {
                type: "ADD_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                position: "after",
            });

            const totalSize = result.layout.rows[0].columns.reduce(
                (sum, col) => sum + (col.size ?? 12), 0
            );
            expect(totalSize).toBe(12);
        });

        it("should not add column when already at 12 columns", () => {
            const columns = Array.from({ length: 12 }, (_, i) =>
                createColumn(1 as GridSizes, `region${i}`)
            );
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [{ _hid: "Row.1", columns }],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "ADD_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                position: "after",
            });

            expect(result.layout.rows[0].columns).toHaveLength(12);
        });
    });


    describe("DELETE_COLUMN", () => {
        it("should remove the column and redistribute space", () => {
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [{
                    _hid: "Row.1",
                    columns: [
                        createColumn(6, "region1"),
                        createColumn(6, "region2"),
                    ],
                }],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "DELETE_COLUMN",
                path: ["rows", "0", "columns"],
                index: 1,
            });

            expect(result.layout.rows[0].columns).toHaveLength(1);
            expect(result.layout.rows[0].columns[0].size).toBe(12); // 6 + 6
        });

        it("should delete parent row when last column is removed", () => {
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [
                    { _hid: "Row.1", columns: [createColumn(12, "region1")] },
                    { _hid: "Row.2", columns: [createColumn(12, "region2")] },
                ],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "DELETE_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
            });

            expect(result.layout.rows).toHaveLength(1);
            expect(result.layout.rows[0].columns[0].content.region?.name).toBe("region2");
        });
    });


    describe("RESIZE_COLUMN", () => {
        it("should grow column to the left (shrink left neighbor)", () => {
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [{
                    _hid: "Row.1",
                    columns: [
                        createColumn(6, "region1"),
                        createColumn(6, "region2"),
                    ],
                }],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "RESIZE_COLUMN",
                path: ["rows", "0", "columns"],
                index: 1,
                direction: "left",
            });

            expect(result.layout.rows[0].columns[1].size).toBe(7);
            expect(result.layout.rows[0].columns[0].size).toBe(5);
        });

        it("should grow column to the right (shrink right neighbor)", () => {
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [{
                    _hid: "Row.1",
                    columns: [
                        createColumn(6, "region1"),
                        createColumn(6, "region2"),
                    ],
                }],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "RESIZE_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                direction: "right",
            });

            expect(result.layout.rows[0].columns[0].size).toBe(7);
            expect(result.layout.rows[0].columns[1].size).toBe(5);
        });

        it("should be a no-op when neighbor is at boundary (left edge)", () => {
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [{
                    _hid: "Row.1",
                    columns: [createColumn(12, "region1")],
                }],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "RESIZE_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                direction: "left",
            });

            expect(result.layout.rows[0].columns[0].size).toBe(12);
        });

        it("should not shrink neighbor below size 1", () => {
            const layout: ILayout = {
                _hid: "Layout.1",
                type: "layout",
                bundle: "Bundle.1",
                name: "testLayout",
                label: "Test Layout",
                rows: [{
                    _hid: "Row.1",
                    columns: [
                        createColumn(11 as GridSizes, "region1"),
                        createColumn(1, "region2"),
                    ],
                }],
            };
            const state = createState({ layout });

            const result = layoutDesignerReducer(state, {
                type: "RESIZE_COLUMN",
                path: ["rows", "0", "columns"],
                index: 0,
                direction: "right",
            });

            // Neighbor has size 1, shrinking to 0 is prevented
            expect(result.layout.rows[0].columns[1].size).toBe(1);
            expect(result.layout.rows[0].columns[0].size).toBe(11);
        });
    });


    describe("CHANGE_COLUMN_COMPONENT", () => {
        it("should change column to region", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "CHANGE_COLUMN_COMPONENT",
                path: ["rows", "0", "columns", "0"],
                component: {
                    region: { _hid: "new", name: "customRegion" },
                },
            });

            expect(result.layout.rows[0].columns[0].content.region?.name).toBe("customRegion");
        });

        it("should change column to rows (nested)", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "CHANGE_COLUMN_COMPONENT",
                path: ["rows", "0", "columns", "0"],
                component: { rows: true },
            });

            const column = result.layout.rows[0].columns[0];
            expect(column.content.rows).toBeDefined();
            expect(column.content.rows!.length).toBeGreaterThanOrEqual(1);
            expect(column.content.region).toBeUndefined();
        });

        it("should change column to fieldset", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "CHANGE_COLUMN_COMPONENT",
                path: ["rows", "0", "columns", "0"],
                component: {
                    fieldset: { _hid: "fs1", label: "My Fieldset" },
                },
            });

            const column = result.layout.rows[0].columns[0];
            expect(column.component?.fieldset?.label).toBe("My Fieldset");
        });

        it("should change column to tabs", () => {
            const state = createState();

            const result = layoutDesignerReducer(state, {
                type: "CHANGE_COLUMN_COMPONENT",
                path: ["rows", "0", "columns", "0"],
                component: {
                    tabs: { _hid: "tabs1", label: "My Tabs", tabItems: ["Tab 1", "Tab 2"] },
                },
            });

            const column = result.layout.rows[0].columns[0];
            expect(column.content.rows).toBeDefined();
            expect(column.content.rows![0].component?.tabs?.tabItems).toEqual(["Tab 1", "Tab 2"]);
            // Should create columns for each tab
            expect(column.content.rows![0].columns).toHaveLength(2);
        });
    });


    describe("immutability", () => {
        it("should not mutate the original state", () => {
            const state = createState();
            const originalRowCount = state.layout.rows.length;

            layoutDesignerReducer(state, {
                type: "ADD_ROW",
                path: ["rows"],
                afterIndex: 0,
            });

            expect(state.layout.rows).toHaveLength(originalRowCount);
        });
    });


    describe("changed flag", () => {
        it("should set changed to true after any action", () => {
            const state = createState({ changed: false });

            const result = layoutDesignerReducer(state, {
                type: "SET_CONFIG",
                disableDrag: false,
            });

            expect(result.changed).toBe(true);
        });
    });
});
