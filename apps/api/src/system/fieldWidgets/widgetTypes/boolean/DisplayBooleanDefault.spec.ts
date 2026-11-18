import DisplayBooleanDefault from "./DisplayBooleanDefault.js";

/**
 * @file Tests of the default boolean display type: its colours for true and false are checked as
 * colours (`format: "color"`), so only a herp-ui colour, a semantic name or `#rrggbb` is stored.
 */

describe("DisplayBooleanDefault", () => {
    it("checks the colours for true and false as colours", () => {
        const schema = DisplayBooleanDefault.configurationSchema as Record<string, { options?: { format?: string } }>;
        expect(schema.trueColor?.options?.format).toBe("color");
        expect(schema.falseColor?.options?.format).toBe("color");
    });
});
