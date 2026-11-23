import { describe, expect, it } from "vitest";
import { tabLabelText } from "./tabLabel";

/**
 * @file Spec of tabLabelText: which resolved tab labels go through translation.
 */

const t = (text: string) => `de:${text}`;

describe("tabLabelText", () => {
    it("translates a static tab label", () => {
        expect(tabLabelText("Orders", "Orders", false, t)).toBe("de:Orders");
    });

    it("keeps a resolved record value untranslated", () => {
        expect(tabLabelText("{{context(contentValues:/title;defaultValue:Variant)}}", "V-1001", false, t)).toBe("V-1001");
    });

    it("translates the default value when a single expression fell back to it", () => {
        expect(tabLabelText("{{context(contentValues:/order.orderNumber;defaultValue:Complaint)}}", "Complaint", true, t)).toBe("de:Complaint");
    });

    it("keeps a mixed label untranslated even when one part fell back", () => {
        expect(tabLabelText("Order {{context(formValues:/number;defaultValue:new)}}", "Order new", true, t)).toBe("Order new");
    });
});
