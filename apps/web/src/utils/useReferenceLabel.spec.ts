import type { ContextData } from "herp-context";
import type { IFieldWidget, IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { getLabel, getLabelKey } from "./helper";
import { labelTemplateFits, resolveReferenceLabel, widgetLabelTemplate } from "./useReferenceLabel";

/**
 * @file Specs of the label of a referenced record: the widget's label override (`labelTemplate`) comes
 * first, then the label the api resolved (`_label`), then the title/label/name guess. `getLabel`
 * takes no label field any more, only the length limit. One override of a referenceMultiple fits
 * only the types whose entity has a field it reads (labelTemplateFits).
 */

const ORDER: IValues = {
    _hid: "Content__sales__orders.65f000000000000000000001",
    _label: "4711 - ACME",
    title: "Order title",
    number: "4711",
    customer: { _hid: "Content__crm__customers.65f000000000000000000002", name: "ACME" },
};

describe("resolveReferenceLabel", () => {
    it("takes the label override of the widget first", () => {
        const widgetTemplate = "No. {{context(referencedContent:/number)}} for {{context(referencedContent:/customer.name)}}";
        expect(resolveReferenceLabel({ content: ORDER, widgetTemplate })).toBe("No. 4711 for ACME");
    });

    it("takes the label the api resolved when there is no override", () => {
        expect(resolveReferenceLabel({ content: ORDER })).toBe("4711 - ACME");
    });

    it("takes the label the api resolved when the override resolves to nothing", () => {
        expect(resolveReferenceLabel({ content: ORDER, widgetTemplate: "{{context(referencedContent:/missing;defaultValue:)}}" })).toBe("4711 - ACME");
    });

    it("ignores an override without pills, it would name every record the same", () => {
        expect(resolveReferenceLabel({ content: ORDER, widgetTemplate: "Select an Article" })).toBe("4711 - ACME");
    });

    it("guesses the label without an override and without a label of the api", () => {
        const { _label: _ignored, ...withoutLabel } = ORDER;
        expect(resolveReferenceLabel({ content: withoutLabel as IValues })).toBe("Order title");
    });

    it("resolves the keys of the host context from the context data", () => {
        const contextData = { currentUser: { values: { name: "Ada" } } } as unknown as ContextData;
        const widgetTemplate = "{{context(referencedContent:/number)}} ({{context(currentUser:/name)}})";
        expect(resolveReferenceLabel({ content: ORDER, widgetTemplate, contextData })).toBe("4711 (Ada)");
    });

    it("is empty without a record", () => {
        expect(resolveReferenceLabel({ content: undefined, widgetTemplate: "{{context(referencedContent:/number)}}" })).toBe("");
    });
});

describe("widgetLabelTemplate", () => {
    it("reads the label override of a widget, empty text is none", () => {
        const widgetOf = (configuration: Record<string, unknown>) => ({ configuration }) as unknown as IFieldWidget;
        expect(widgetLabelTemplate(widgetOf({ labelTemplate: "{{context(referencedContent:/name)}}" }))).toBe("{{context(referencedContent:/name)}}");
        expect(widgetLabelTemplate(widgetOf({ labelTemplate: "  " }))).toBeUndefined();
        expect(widgetLabelTemplate(widgetOf({ labelTemplate: 3 }))).toBeUndefined();
        expect(widgetLabelTemplate(undefined)).toBeUndefined();
    });
});

describe("getLabel", () => {
    it("prefers the label of the api over the guess", () => {
        expect(getLabel(ORDER)).toBe("4711 - ACME");
        expect(getLabel({ _hid: "X.1", name: "Plain" } as IValues)).toBe("Plain");
    });

    it("takes the length limit as its second argument", () => {
        expect(getLabel({ _hid: "X.1", title: "abcdef" } as IValues, 3)).toBe("abc…");
        expect(getLabel({ _hid: "X.1", title: "abcdef" } as IValues, -1)).toBe("abcdef");
    });

    it("takes a label field a caller gives before the label of the api, when the document has it", () => {
        expect(getLabel(ORDER, undefined, "number")).toBe("4711");
        expect(getLabel(ORDER, undefined, "missing")).toBe("4711 - ACME");
        expect(getLabel({ _hid: "X.1", code: "abcdef" } as IValues, 3, "code")).toBe("abc…");
    });
});

describe("getLabelKey", () => {
    const ITEM = { _hid: "X.1", title: "Title", code: "C-1" } as unknown as IValues;

    it("guesses the key that names a document", () => {
        expect(getLabelKey(ITEM)).toBe("title");
    });

    it("takes a label field a caller gives, when the document has it", () => {
        expect(getLabelKey(ITEM, "code")).toBe("code");
    });

    it("guesses when the document does not have the given label field", () => {
        expect(getLabelKey(ITEM, "missing")).toBe("title");
    });
});

describe("labelTemplateFits", () => {
    const CODE = "{{context(referencedContent:/code;defaultValue:-)}}";

    it("fits an entity that has a field the override reads", () => {
        expect(labelTemplateFits(CODE, ["code", "title"])).toBe(true);
        expect(labelTemplateFits("{{context(referencedContent:/customer.name)}}", ["customer"])).toBe(true);
    });

    it("does not fit an entity without any field the override reads", () => {
        expect(labelTemplateFits(CODE, ["number", "title"])).toBe(false);
    });

    it("fits while the fields of the entity are not known", () => {
        expect(labelTemplateFits(CODE, undefined)).toBe(true);
    });

    it("fits every entity when the override reads no field of the record", () => {
        expect(labelTemplateFits("{{context(currentUser:/name)}}", ["title"])).toBe(true);
        expect(labelTemplateFits(undefined, ["title"])).toBe(true);
    });
});
