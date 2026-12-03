import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import { appBlocksIssues, appBlocksOf, blockTypes, validateBlocks } from "herp-blocks";
import { pdfDocument } from "./documentType.js";

/**
 * @file Specs of the PDF app's document type: which blocks a PDF template may
 * hold and what its renderer can do. The renderer map is compiled against it,
 * so a block listed here without a renderer fails the build.
 */
describe("pdfDocument", () => {

    it("is named with the app's name and carries its own hid", () => {
        expect(pdfDocument.name).toBe("pdf.herp.app/document");
        // The SDK refuses a document type that does not start with the name in the manifest, and
        // it does so only when the app starts. So a renamed app fails here first.
        const manifestName = /^name:\s*(\S+)\s*$/m.exec(readFileSync("manifest.yml", "utf8"))?.[1];
        expect(pdfDocument.name.split("/")[0]).toBe(manifestName);
        expect(pdfDocument._hid).toBe("BlockDocumentType.6b10473ec661ab965b32baf9");
    });

    it("lists the blocks the PDF renderer draws, as herp-blocks describes them", () => {
        expect(Object.keys(pdfDocument.blocks).sort()).toEqual(["address", "columns", "image", "qrCode", "spacer", "table", "text", "totals"]);
        for (const [type, descriptor] of Object.entries(pdfDocument.blocks)) {
            expect(descriptor).toBe(blockTypes[type as keyof typeof blockTypes]);
        }
    });

    it("has a stylesheet and draws no round image", () => {
        expect(pdfDocument.capabilities).toEqual(["stylesheet"]);
        const issues = validateBlocks([{ type: "image", asset: "x", className: "logo", round: true }], { documentType: pdfDocument });
        expect(issues.map((issue) => `${issue.path} ${issue.message}`)).toEqual(["blocks[0].round is not read by pdf.herp.app/document"]);
    });

    it("is taken by the core as the app registers it", () => {
        const registration: unknown = JSON.parse(JSON.stringify(appBlocksOf([pdfDocument])));
        expect(appBlocksIssues(registration, "pdf.herp.app")).toEqual([]);
    });

    it("refuses the blocks only an e-mail draws", () => {
        const issues = validateBlocks([{ type: "markdown", body: "# x" }, { type: "button", label: "x", href: "https://example.org" }], { documentType: pdfDocument });
        expect(issues.map((issue) => issue.code)).toEqual(["notInDocumentType", "notInDocumentType"]);
    });
});
