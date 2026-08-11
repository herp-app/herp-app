import { expandListNodes } from "./mountExpansion.js";
import type { IMountChild } from "./types.js";

describe("expandListNodes", () => {
    it("expands string items into one node per item", () => {
        const nodes: Array<IMountChild> = [
            {
                list: ["A632", "A644"],
                children: [
                    {
                        name: "{{context(list:/item)}}",
                        label: "{{context(list:/item)}}",
                        entity: "masterdata__products",
                        filter: { fields: { skuCustomer: { $regex: "{{context(list:/item)}}" } } },
                        children: [],
                    },
                ],
            },
        ];

        const expanded = expandListNodes(nodes);
        expect(expanded).toHaveLength(2);
        expect(expanded[0].name).toBe("A632");
        expect(expanded[1].name).toBe("A644");
        expect(expanded[0].filter).toEqual({ fields: { skuCustomer: { $regex: "A632" } } });
        expect(expanded[0].list).toBeUndefined();
    });

    it("keeps runtime expressions (record/currentUser) untouched", () => {
        const expanded = expandListNodes([
            {
                list: ["A632"],
                children: [
                    {
                        name: "{{context(list:/item)}}",
                        entity: "masterdata__products",
                        recordLabel: "{{context(record:/skuCustomer)}} - {{context(record:/title)}}",
                        filter: {
                            fields: {
                                skuCustomer: { $regex: "{{context(list:/item)}}" },
                                createdBy: { $eq: "{{context(currentUser:/_hid)}}" },
                            },
                        },
                        children: [],
                    },
                ],
            },
        ]);

        expect(expanded[0].recordLabel).toBe("{{context(record:/skuCustomer)}} - {{context(record:/title)}}");
        const fields = expanded[0].filter?.fields as Record<string, Record<string, string>>;
        expect(fields.skuCustomer.$regex).toBe("A632");
        expect(fields.createdBy.$eq).toBe("{{context(currentUser:/_hid)}}");
    });

    it("supports object items via property paths", () => {
        const expanded = expandListNodes([
            {
                list: [
                    { code: "A632", title: "Türschilder" },
                    { code: "Q410", title: "Aufkleber" },
                ],
                children: [
                    { name: "{{context(list:/code)}}", label: "{{context(list:/code)}} – {{context(list:/title)}}", children: [] },
                ],
            },
        ]);

        expect(expanded.map((node) => node.label)).toEqual(["A632 – Türschilder", "Q410 – Aufkleber"]);
    });

    it("expands templates deeply, including nested children", () => {
        const expanded = expandListNodes([
            {
                list: ["A632"],
                children: [
                    {
                        name: "{{context(list:/item)}}",
                        children: [
                            { name: "inner-{{context(list:/item)}}", entity: "masterdata__products", children: [] },
                        ],
                    },
                ],
            },
        ]);

        expect(expanded[0].name).toBe("A632");
        expect(expanded[0].children?.[0].name).toBe("inner-A632");
    });

    it("expands nested loops", () => {
        const expanded = expandListNodes([
            {
                list: ["X"],
                children: [
                    {
                        name: "{{context(list:/item)}}",
                        children: [
                            {
                                list: ["1", "2"],
                                children: [{ name: "sub-{{context(list:/item)}}", children: [] }],
                            },
                        ],
                    },
                ],
            },
        ]);

        expect(expanded[0].name).toBe("X");
        expect(expanded[0].children?.map((node) => node.name)).toEqual(["sub-1", "sub-2"]);
    });

    it("merges outer loop values into inner templates (inner shadows)", () => {
        const expanded = expandListNodes([
            {
                list: [{ code: "A632" }],
                children: [
                    {
                        name: "{{context(list:/code)}}",
                        children: [
                            {
                                list: ["front", "back"],
                                children: [{ name: "{{context(list:/code)}}-{{context(list:/item)}}", children: [] }],
                            },
                        ],
                    },
                ],
            },
        ]);

        expect(expanded[0].children?.map((node) => node.name)).toEqual(["A632-front", "A632-back"]);
    });

    it("leaves loop-free trees alone and recurses into children", () => {
        const nodes: Array<IMountChild> = [
            { name: "static", children: [{ list: ["A"], children: [{ name: "{{context(list:/item)}}", children: [] }] }] },
        ];
        const expanded = expandListNodes(nodes);
        expect(expanded[0].name).toBe("static");
        expect(expanded[0].children?.[0].name).toBe("A");
    });

    it("expands an empty list to nothing", () => {
        expect(expandListNodes([{ list: [], children: [{ name: "x", children: [] }] }])).toEqual([]);
    });
});
