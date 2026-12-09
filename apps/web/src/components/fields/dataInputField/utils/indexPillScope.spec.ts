import type { EditorState } from "lexical";
import herpStringToLexical from "./herpStringToLexical";
import lexicalToHerpStringifier from "./lexicalToHerpStringifier";
import { indexPillLabel, indexScopeFromParam, indexScopeParam } from "./indexPillScope";

/**
 * @file Tests of the scope of an index pill (`{{index(name;length;scope:…)}}`): a format keeps its
 * scope through the designer's editor state, and the pill edits the scope as one text of
 * `record:/path` entries and shows it in its label.
 */

/** The editor state the designer would hold for a format, as lexicalToHerpStringifier reads it. */
function editorStateOf(format: string): EditorState {
    const json: unknown = JSON.parse(herpStringToLexical(format));
    return { toJSON: () => json } as unknown as EditorState;
}

describe("index pill scope", () => {
    it("keeps the scope of a format through the editor state", () => {
        const format = "{{context(record:/product.code;defaultValue:X)}}{{index(productSku;4;scope:record:/product.productType.code,record:/product.code)}}";

        expect(lexicalToHerpStringifier(editorStateOf(format))).toBe(format);
    });

    it("keeps a format without scope exactly as it was", () => {
        expect(lexicalToHerpStringifier(editorStateOf("A-{{index(orderNumber;5)}}"))).toBe("A-{{index(orderNumber;5)}}");
    });

    it("edits the scope as one text of paths and reads it back", () => {
        const scope = [{ contextKey: "record", path: "/product.productType.code" }, { contextKey: "record", path: "/product.code" }];

        expect(indexScopeParam(scope)).toBe("record:/product.productType.code,record:/product.code");
        expect(indexScopeParam(undefined)).toBe("");
        expect(indexScopeFromParam("record:/product.productType.code, record:/product.code")).toEqual(scope);
        expect(indexScopeFromParam("")).toBeUndefined();
        expect(indexScopeFromParam("record")).toBeUndefined();
    });

    it("shows the scope paths in the label", () => {
        expect(indexPillLabel("productSku", 4, [{ contextKey: "record", path: "/product.code" }])).toBe("productSku;4 · per product.code");
        expect(indexPillLabel("orderNumber", 5)).toBe("orderNumber;5");
    });
});
