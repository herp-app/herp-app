import { describe, expect, it, vi } from "vitest";
import { ITEM_SCHEMA } from "./EnumerationItemsEditor";

/**
 * @file Spec of the item row form of the enumeration items editor: the colour of an item is picked with
 * the normal colour picker (the ten herp-ui colours and a free hex) and checked as a colour, like every
 * other colour field.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => children,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

/** The widget type of the colour picker input (FieldStringColor). */
const COLOR_WIDGET = "FieldWidgetType.67ce1a01b3f4e7a1c0d5e003";

describe("EnumerationItemsEditor item form", () => {
    it("picks the item colour with the colour picker and checks it as a colour", () => {
        const color = ITEM_SCHEMA.color as unknown as {
            fieldType: string;
            options?: { format?: string };
            defaultInputWidget?: { widgetType?: string };
            items?: unknown;
        };
        expect(color.fieldType).toBe("string");
        expect(color.options?.format).toBe("color");
        expect(color.defaultInputWidget?.widgetType).toBe(COLOR_WIDGET);
        expect(color.items).toBeUndefined();
    });
});
