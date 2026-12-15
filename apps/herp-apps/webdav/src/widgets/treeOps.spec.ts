import { describe, expect, it } from "@jest/globals";
import {
    addMountNode,
    allowedChildKinds,
    ancestorKeysOf,
    canPasteAt,
    keysAfterMove,
    keysAfterRemove,
    moveMountNode,
    newMountNode,
    parentKeysOf,
    patchMountNode,
    removeMountNode,
    replaceMountNode,
} from "./treeOps.js";
import type { IMountChild } from "../types.js";

/**
 * @file Specs of the tree operations of the folder editor: what may be added where, the blank node
 * of each kind, and adding, removing, moving, patching and replacing a node by its path. Every
 * operation returns a new tree and leaves the old one as it was. Where a copied folder may be
 * pasted. And the keys of the open folders
 * (a path joined with dots): every folder with subfolders, the ancestors of a folder, and the keys
 * moved along when a folder moves or is removed.
 */

const TREE: Array<IMountChild> = [
    {
        name: "orders",
        label: "Aufträge",
        entity: "crm__order",
        children: [
            { reference: "positions", children: [{ asset: "files" }] },
            { asset: "documents" },
        ],
    },
    { name: "products", label: "Produkte", children: [{ label: "Banner", entity: "crm__product" }] },
];

describe("allowedChildKinds", () => {
    it("offers what the resolver can use in each place", () => {
        expect(allowedChildKinds(TREE, [])).toEqual(["static", "entity"]);
        expect(allowedChildKinds(TREE, [1])).toEqual(["static", "entity", "loop"]);
        expect(allowedChildKinds(TREE, [0])).toEqual(["reference", "items", "asset", "dynamicAssets", "entity", "static", "loop"]);
        expect(allowedChildKinds(TREE, [0, 1])).toEqual([]);
    });
});

describe("canPasteAt", () => {
    it("takes a copied folder only where its kind can be added", () => {
        const assetFolder = TREE[0].children?.[1] as IMountChild;
        expect(canPasteAt(TREE, [0], assetFolder)).toBe(true);
        expect(canPasteAt(TREE, [], assetFolder)).toBe(false);
        expect(canPasteAt(TREE, [1], assetFolder)).toBe(false);
        expect(canPasteAt(TREE, [0, 1], { label: "x" })).toBe(false);
        expect(canPasteAt(TREE, [], TREE[0])).toBe(true);
        expect(canPasteAt(TREE, [], { list: ["a"], children: [] })).toBe(false);
        expect(canPasteAt(TREE, [1], { list: ["a"], children: [] })).toBe(true);
    });
});

describe("newMountNode", () => {
    it("starts each kind blank, with its kind key set, and a name at the top", () => {
        expect(newMountNode("static", "top")).toEqual({ name: "", label: "" });
        expect(newMountNode("entity", "top")).toEqual({ name: "", label: "", entity: "" });
        expect(newMountNode("static", "outside")).toEqual({ label: "" });
        expect(newMountNode("entity", "record")).toEqual({ label: "", entity: "" });
        expect(newMountNode("reference", "record")).toEqual({ reference: "" });
        expect(newMountNode("items", "record")).toEqual({ items: "" });
        expect(newMountNode("asset", "record")).toEqual({ asset: "" });
        expect(newMountNode("dynamicAssets", "record")).toEqual({ dynamicAssets: "" });
        expect(newMountNode("loop", "outside")).toEqual({ list: [], children: [] });
    });
});

describe("addMountNode", () => {
    it("appends at the top and below a node, and gives the path of the new node", () => {
        const before = JSON.stringify(TREE);

        const top = addMountNode(TREE, [], { name: "new" });
        expect(top.mounts).toHaveLength(3);
        expect(top.path).toEqual([2]);

        const nested = addMountNode(TREE, [0, 1], { label: "x" });
        expect(nested.mounts[0].children?.[1].children).toEqual([{ label: "x" }]);
        expect(nested.path).toEqual([0, 1, 0]);

        expect(JSON.stringify(TREE)).toBe(before);
    });
});

describe("removeMountNode", () => {
    it("removes a node with what is below it", () => {
        expect(removeMountNode(TREE, [0, 0])[0].children).toEqual([{ asset: "documents" }]);
        expect(removeMountNode(TREE, [1])).toHaveLength(1);
        expect(TREE[0].children).toHaveLength(2);
    });
});

describe("moveMountNode", () => {
    it("swaps a node with its neighbour and gives its new path", () => {
        const down = moveMountNode(TREE, [0, 0], 1);
        expect(down.mounts[0].children?.map((node) => node.asset ?? node.reference)).toEqual(["documents", "positions"]);
        expect(down.path).toEqual([0, 1]);

        const up = moveMountNode(TREE, [1], -1);
        expect(up.mounts.map((node) => node.name)).toEqual(["products", "orders"]);
        expect(up.path).toEqual([0]);
    });

    it("leaves a node at the edge where it is", () => {
        const first = moveMountNode(TREE, [0], -1);
        expect(first.mounts).toBe(TREE);
        expect(first.path).toEqual([0]);
        const last = moveMountNode(TREE, [0, 1], 1);
        expect(last.mounts).toBe(TREE);
        expect(last.path).toEqual([0, 1]);
    });
});

describe("patchMountNode and replaceMountNode", () => {
    it("sets keys, removes a key set to undefined, and keeps the children", () => {
        const patched = patchMountNode(TREE, [0], { label: "Orders", recordLabel: "{{context(record:/no)}}", name: undefined });
        expect(patched[0]).toEqual({
            label: "Orders",
            entity: "crm__order",
            recordLabel: "{{context(record:/no)}}",
            children: TREE[0].children,
        });
        expect(TREE[0].name).toBe("orders");
    });

    it("replaces a node in its place", () => {
        const replaced = replaceMountNode(TREE, [1, 0], { label: "Alle", entity: "crm__product", listLimit: 5 });
        expect(replaced[1].children).toEqual([{ label: "Alle", entity: "crm__product", listLimit: 5 }]);
        expect(TREE[1].children?.[0].label).toBe("Banner");
    });
});

describe("keys of the open folders", () => {
    const keys = (set: ReadonlySet<string>): Array<string> => [...set].sort();

    it("names every folder that has subfolders", () => {
        expect(keys(parentKeysOf(TREE))).toEqual(["0", "0.0", "1"]);
    });

    it("names the ancestors of a folder", () => {
        expect(ancestorKeysOf([0, 0, 0])).toEqual(["0", "0.0"]);
        expect(ancestorKeysOf([1])).toEqual([]);
    });

    it("swaps the keys of two neighbours that change places, with what is below them", () => {
        const open = new Set(["0", "0.0", "0.0.3", "1", "10"]);
        expect(keys(keysAfterMove(open, [0], 1))).toEqual(["0", "1", "1.0", "1.0.3", "10"]);
        expect(keys(keysAfterMove(new Set(["0.1", "0.1.2"]), [0, 1], -1))).toEqual(["0.0", "0.0.2"]);
    });

    it("drops the keys of a removed folder and moves its later siblings up", () => {
        const open = new Set(["0", "0.0", "0.1", "0.1.4", "0.2", "1", "10"]);
        expect(keys(keysAfterRemove(open, [0, 0]))).toEqual(["0", "0.0", "0.0.4", "0.1", "1", "10"]);
        expect(keys(keysAfterRemove(new Set(["0", "0.1", "1", "1.2", "2"]), [0]))).toEqual(["0", "0.2", "1"]);
    });
});
