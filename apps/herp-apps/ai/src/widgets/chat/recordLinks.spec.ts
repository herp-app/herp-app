import { describe, expect, it } from "@jest/globals";
import { isRecordHid, markRecordHids, recordTypeLabel } from "./recordLinks.js";

/**
 * @file Specs of the record hids in an answer: which strings are hids of records, how a bare hid in
 * the markdown becomes a code span (so its double underscores are not read as bold and the panel
 * can turn it into a link), and that code, code blocks and link targets stay as they are.
 */

const HID = "Content__crm__customer.65ab12cd34ef56ab78cd90ef";
const OTHER = "Content__orders__orderPosition.0123456789abcdef01234567";

describe("isRecordHid", () => {

    it("knows the hid of a record", () => {
        expect(isRecordHid(HID)).toBe(true);
        expect(isRecordHid(OTHER)).toBe(true);
    });

    it("refuses other hids and broken ones", () => {
        expect(isRecordHid("Entity.65ab12cd34ef56ab78cd90ef")).toBe(false);
        expect(isRecordHid("Content__crm.65ab12cd34ef56ab78cd90ef")).toBe(false);
        expect(isRecordHid("Content__crm__customer.65AB12CD34EF56AB78CD90EF")).toBe(false);
        expect(isRecordHid("Content__crm__customer.65ab12cd")).toBe(false);
        expect(isRecordHid(` ${HID}`)).toBe(false);
        expect(isRecordHid(undefined)).toBe(false);
    });
});

describe("recordTypeLabel", () => {

    it("names the entity of a record hid", () => {
        expect(recordTypeLabel(HID)).toBe("customer");
        expect(recordTypeLabel(OTHER)).toBe("orderPosition");
    });
});

describe("markRecordHids", () => {

    it("puts a bare hid into a code span", () => {
        expect(markRecordHids(`Customer ACME (${HID}) is active.`)).toBe(`Customer ACME (\`${HID}\`) is active.`);
        expect(markRecordHids(`${HID}, ${OTHER}`)).toBe(`\`${HID}\`, \`${OTHER}\``);
    });

    it("finds a hid in bold text and in a list", () => {
        expect(markRecordHids(`- **${HID}**: open`)).toBe(`- **\`${HID}\`**: open`);
    });

    it("leaves a hid in a code span or a code block alone", () => {
        const text = `See \`${HID}\`.\n\n\`\`\`\n${HID}\n\`\`\`\n`;

        expect(markRecordHids(text)).toBe(text);
    });

    it("leaves the target of a markdown link alone", () => {
        const text = `[Order 4711](${HID})`;

        expect(markRecordHids(text)).toBe(text);
    });

    it("leaves a hid inside a longer word or address alone", () => {
        const text = `https://example.com/${HID} and x${HID}`;

        expect(markRecordHids(text)).toBe(text);
    });

    it("changes nothing in a text without hids", () => {
        const text = "Nothing __bold__ here.";

        expect(markRecordHids(text)).toBe(text);
    });
});
