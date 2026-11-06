import { parse, stringify } from "herp-expressions";
import { DEFAULT_TRUNCATE_LENGTH, dataPillExpression, dataPillTransform, dataPillTransformParams } from "./dataPillTransform";

/**
 * @file Tests of the data pill's value transform: splitting it into the pill's params, writing the
 * params back (always canonical, a malformed length keeps the previous one), and the expression a
 * pill is stringified to (only transforms the parser keeps).
 */

describe("dataPillTransform", () => {
    it("splits a written transform into the pill's params", () => {
        expect(dataPillTransformParams("")).toEqual({ transform: "", length: "" });
        expect(dataPillTransformParams("count")).toEqual({ transform: "count", length: "" });
        expect(dataPillTransformParams("truncate:120")).toEqual({ transform: "truncate", length: "120" });
    });

    it("starts truncate at the default length and keeps a typed length while it stays picked", () => {
        expect(dataPillTransform({ transform: "truncate", length: "" }, "count")).toBe(`truncate:${DEFAULT_TRUNCATE_LENGTH}`);
        expect(dataPillTransform({ transform: "truncate", length: 40 }, "truncate:120")).toBe("truncate:40");
        expect(dataPillTransform({ transform: "count", length: "40" }, "truncate:40")).toBe("count");
        expect(dataPillTransform({ transform: "", length: "40" }, "truncate:40")).toBe("");
    });

    it("keeps the previous valid length when the typed one is malformed", () => {
        expect(dataPillTransform({ transform: "truncate", length: 0 }, "truncate:40")).toBe("truncate:40");
        expect(dataPillTransform({ transform: "truncate", length: 1.5 }, "truncate:40")).toBe("truncate:40");
        expect(dataPillTransform({ transform: "truncate", length: -3 }, "truncate:40")).toBe("truncate:40");
        expect(dataPillTransform({ transform: "truncate", length: "" }, "truncate:40")).toBe("truncate:40");
        expect(dataPillTransform({ transform: "truncate", length: 0 }, "truncate:0")).toBe(`truncate:${DEFAULT_TRUNCATE_LENGTH}`);
        expect(dataPillTransform({ transform: "truncate", length: 40 }, "truncate:0")).toBe("truncate:40");
    });

    it("stringifies a pill with the transforms the parser keeps and leaves a malformed one out", () => {
        const truncated = dataPillExpression("contentValues", "/subject", "defaultValue:-", "truncate:80");
        expect(stringify([truncated])).toBe("{{context(contentValues:/subject;defaultValue:-;truncate:80)}}");
        expect(parse(stringify([truncated]))).toEqual([truncated]);

        expect(dataPillExpression("contentValues", "/tags", "", "count").transform).toBe("count");
        expect(dataPillExpression("contentValues", "/subject", "", "truncate:0").transform).toBeUndefined();
        expect(dataPillExpression("contentValues", "/subject", "", undefined).transform).toBeUndefined();
    });
});
