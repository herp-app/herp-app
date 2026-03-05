import { describe, it, expect } from "vitest";
import { getNewRow, getNewColumn, getNewLayout } from "./LayoutDataGenerator";

describe("LayoutDataGenerator", () => {

    describe("getNewRow", () => {
        it("should create a row with _hid and empty columns by default", () => {
            const row = getNewRow();
            expect(row._hid).toBeDefined();
            expect(row.columns).toEqual([]);
        });

        it("should create a row with the provided columns", () => {
            const col = getNewColumn(6, "region1");
            const row = getNewRow([col]);
            expect(row.columns).toHaveLength(1);
            expect(row.columns[0].size).toBe(6);
        });
    });

    describe("getNewColumn", () => {
        it("should create a column with the given size and region name", () => {
            const col = getNewColumn(6, "region1");
            expect(col.size).toBe(6);
            expect(col.content.region).toBeDefined();
            expect(col.content.region!.name).toBe("region1");
            expect(col.content.region!._hid).toBeDefined();
        });

        it("should create a column without region when no regionName is given", () => {
            const col = getNewColumn(12);
            expect(col.size).toBe(12);
            expect(col.content.region).toBeUndefined();
        });

        it("should default to size 12", () => {
            const col = getNewColumn();
            expect(col.size).toBe(12);
        });
    });

    describe("getNewLayout", () => {
        it("should create a layout with the given metadata", () => {
            const layout = getNewLayout({ bundle: "Bundle.1", name: "myLayout", label: "My Layout" });
            expect(layout.bundle).toBe("Bundle.1");
            expect(layout.name).toBe("myLayout");
            expect(layout.label).toBe("My Layout");
            expect(layout.type).toBe("layout");
        });

        it("should create a layout with 1 row and 1 column of size 12", () => {
            const layout = getNewLayout({ bundle: "B.1", name: "test", label: "Test" });
            expect(layout.rows).toHaveLength(1);
            expect(layout.rows[0].columns).toHaveLength(1);
            expect(layout.rows[0].columns[0].size).toBe(12);
        });

        it("should create a layout with a region in the first column", () => {
            const layout = getNewLayout({ bundle: "B.1", name: "test", label: "Test" });
            expect(layout.rows[0].columns[0].content.region).toBeDefined();
            expect(layout.rows[0].columns[0].content.region!.name).toBe("region1");
        });

        it("should have a valid _hid", () => {
            const layout = getNewLayout({ bundle: "B.1", name: "test", label: "Test" });
            expect(layout._hid).toBeDefined();
        });
    });
});
