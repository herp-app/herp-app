import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { appBlocksIssues, appBlocksOf, blockTypes, validateBlocks } from "herp-blocks";
import { mailTemplate } from "./documentType.js";

/**
 * @file Specs of the e-mail app's document type: which blocks a mail template
 * may hold and what its renderer can do. The renderer map is compiled against
 * it, so a block listed here without a renderer fails the build.
 */
describe("mailTemplate", () => {

    it("is named with the app's name and carries its own hid", () => {
        expect(mailTemplate.name).toBe("email.herp.app/template");
        // The SDK refuses a document type that does not start with the name in the manifest, and
        // it does so only when the app starts. So a renamed app fails here first.
        const manifestName = /^name:\s*(\S+)\s*$/m.exec(readFileSync("manifest.yml", "utf8"))?.[1];
        expect(mailTemplate.name.split("/")[0]).toBe(manifestName);
        expect(mailTemplate._hid).toBe("BlockDocumentType.6b10473e0117a9df4b1986be");
    });

    it("lists the blocks the mail renderer draws, as herp-blocks describes them", () => {
        expect(Object.keys(mailTemplate.blocks).sort()).toEqual(["address", "button", "columns", "image", "markdown", "spacer", "table", "text", "totals"]);
        for (const [type, descriptor] of Object.entries(mailTemplate.blocks)) {
            expect(descriptor).toBe(blockTypes[type as keyof typeof blockTypes]);
        }
    });

    it("draws round images and has no stylesheet", () => {
        expect(mailTemplate.capabilities).toEqual(["roundImage"]);
        const issues = validateBlocks([{ type: "image", asset: "x", className: "logo", round: true }], { documentType: mailTemplate });
        expect(issues.map((issue) => `${issue.path} ${issue.message}`)).toEqual(["blocks[0].className is not read by email.herp.app/template"]);
    });

    it("is taken by the core as the app registers it", () => {
        const registration: unknown = JSON.parse(JSON.stringify(appBlocksOf([mailTemplate])));
        expect(appBlocksIssues(registration, "email.herp.app")).toEqual([]);
    });

    it("refuses the block only a PDF draws", () => {
        const issues = validateBlocks([{ type: "qrCode", value: "x" }], { documentType: mailTemplate });
        expect(issues.map((issue) => issue.code)).toEqual(["notInDocumentType"]);
    });
});
