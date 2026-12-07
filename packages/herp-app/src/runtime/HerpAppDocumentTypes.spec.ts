import { describe, expect, it } from "@jest/globals";
import type { IApp, IAppInstallationData } from "herp-types";
import type { Bound, IBlock, IBlockBase, IBlockTypeDef } from "herp-blocks";
import type HerpConnect from "herp-connect";
import { appBlocksIssues, blockTypes, defineDocumentType } from "herp-blocks";
import HerpAppInstance from "./HerpAppInstance.js";

/**
 * @file Specs of the document types an app declares (`app.documentType`): they travel with the
 * registration as the app's block registration, with every block type once, and what the core
 * would refuse fails already where the app declares it.
 */

const { text, image } = blockTypes;

interface ICoverBlock extends IBlockBase {
    type: "report.herp.app/cover";
    title: Bound;
}

/** A block the app brings itself, next to the blocks of herp-blocks. */
const cover = {
    _hid: "BlockDesignerType.6ad0000000000000000004c1",
    label: "Cover",
    props: {
        style: { kind: "style", label: "Style" },
        className: { kind: "className", label: "CSS class", requires: "stylesheet" },
        title: { kind: "bound", label: "Title", required: true },
    },
} as const satisfies IBlockTypeDef<ICoverBlock>;

const report = defineDocumentType<IBlock | ICoverBlock>()({
    _hid: "BlockDocumentType.6ad0000000000000000004a1",
    name: "report.herp.app/report",
    label: "Report",
    capabilities: ["stylesheet"],
    blocks: { text, image, "report.herp.app/cover": cover },
});

const letter = defineDocumentType()({
    _hid: "BlockDocumentType.6ad0000000000000000004a2",
    name: "report.herp.app/letter",
    label: "Letter",
    capabilities: [],
    blocks: { text },
});

describe("HerpAppInstance document types", () => {

    function createInstance(name = "report.herp.app") {
        const sent: Array<{ path: string; body: IApp }> = [];
        const connector = {
            rest: { post: async (path: string, body: IApp) => { sent.push({ path, body }); return { data: {}, status: 200 }; } },
        } as unknown as HerpConnect;
        const config = {
            _hid: "App.657b2407a7c3fb2008e1c2aa", type: "app", bundle: "spec", name, label: "Report", host: "http://localhost", port: 4999, version: "1.0.0",
        } as unknown as IApp;
        const instance = new HerpAppInstance(connector, config, {} as IAppInstallationData, 5001);
        return { instance, sent };
    }

    it("sends the declared document types with the registration, every block type once", async () => {
        const { instance, sent } = createInstance();
        instance.documentType(report);
        instance.documentType(letter);

        await instance.register();

        expect(sent).toHaveLength(1);
        expect(sent[0]?.path).toBe("/apps/register");
        const blocks = sent[0]?.body.blocks;
        expect(blocks?.documentTypes).toEqual([
            { _hid: "BlockDocumentType.6ad0000000000000000004a1", name: "report.herp.app/report", label: "Report", capabilities: ["stylesheet"], blocks: ["text", "image", "report.herp.app/cover"] },
            { _hid: "BlockDocumentType.6ad0000000000000000004a2", name: "report.herp.app/letter", label: "Letter", capabilities: [], blocks: ["text"] },
        ]);
        expect(Object.keys(blocks?.types ?? {})).toEqual(["text", "image", "report.herp.app/cover"]);
        // What the core checks when it takes the registration.
        expect(appBlocksIssues(JSON.parse(JSON.stringify(blocks)), "report.herp.app")).toEqual([]);
    });

    it("gives the document type back, so it can be declared where it is defined", () => {
        const { instance } = createInstance();

        expect(instance.documentType(report)).toBe(report);
    });

    // The core takes back what an earlier version of the app registered only when it is told.
    it("sends an empty registration for an app that renders no documents", async () => {
        const { instance, sent } = createInstance();

        await instance.register();

        expect(sent[0]?.body.blocks).toEqual({ types: {}, documentTypes: [] });
    });

    it("refuses a document type that is not named with the name of the app", () => {
        const { instance } = createInstance("other.herp.app");

        expect(() => instance.documentType(report)).toThrow(/"report\.herp\.app\/report" does not belong to other\.herp\.app/);
    });

    it("refuses a document type declared twice, by name or by hid", () => {
        const { instance } = createInstance();
        instance.documentType(report);

        expect(() => instance.documentType(report)).toThrow(/"report\.herp\.app\/report" is used twice/);
        expect(() => instance.documentType({ ...letter, _hid: report._hid })).toThrow(/_hid is used twice/);
    });

    it("refuses one block name for two different blocks", () => {
        const { instance } = createInstance();
        instance.documentType(report);
        const otherCover = { ...cover, _hid: "BlockDesignerType.6ad0000000000000000004c2" };

        expect(() => instance.documentType({ ...letter, blocks: { "report.herp.app/cover": otherCover } }))
            .toThrow(/"report\.herp\.app\/cover" stands for two different blocks/);
    });

    it("keeps what was declared before when a declaration is refused", async () => {
        const { instance, sent } = createInstance();
        instance.documentType(letter);
        expect(() => instance.documentType({ ...report, name: "elsewhere.herp.app/report" })).toThrow();

        await instance.register();

        expect(sent[0]?.body.blocks?.documentTypes.map((documentType) => documentType.name)).toEqual(["report.herp.app/letter"]);
    });
});
