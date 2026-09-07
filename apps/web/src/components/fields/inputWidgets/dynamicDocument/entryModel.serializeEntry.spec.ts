import type { IField, IFieldWidget } from "herp-types";
import { serializeEntry } from "./entryModel";

/**
 * Locks the wire shape of a record-embedded schema entry: cleared settings
 * (`null`) and cleared widget slots (`undefined`) are dropped, embedded
 * widgets collapse to hid strings, designer tempHids rotate to stable local
 * hids — once per rotation map.
 */

const BUNDLE = "Bundle.6124a4aa8788c5b5028d333b";

function entry(extra: Record<string, unknown> = {}): IField {
    return {
        _hid: "Field__enumeration.e009611b69054c54567ab6a4",
        type: "field",
        bundle: BUNDLE,
        fieldType: "enumeration",
        name: "typ",
        label: "Typ",
        optional: true,
        items: { pa: "PA" },
        ...extra,
    } as unknown as IField;
}

describe("serializeEntry", () => {

    it("drops a cleared default (null) instead of sending null to the api", () => {
        const out = serializeEntry(entry({ defaultValue: null }), new Map()) as unknown as Record<string, unknown>;
        expect("defaultValue" in out).toBe(false);
        expect(out.items).toEqual({ pa: "PA" });
        expect(out.optional).toBe(true);
    });

    it("keeps a set default and every other non-null setting", () => {
        const out = serializeEntry(entry({ defaultValue: "pa", description: "" }), new Map()) as unknown as Record<string, unknown>;
        expect(out.defaultValue).toBe("pa");
        expect(out.description).toBe("");
    });

    it("drops cleared widget slots and collapses an embedded widget to hid strings", () => {
        const widget = {
            _hid: "FieldWidget.6a97f159c1cf8857784e93fd",
            widgetType: { _hid: "FieldWidgetType.62bab7138aa7ae27d6c61e85" },
            configuration: { step: 1 },
        } as unknown as IFieldWidget;
        const out = serializeEntry(
            entry({ defaultInputWidget: widget, defaultDisplayWidget: undefined }),
            new Map(),
        ) as unknown as { defaultInputWidget: Record<string, unknown>; defaultDisplayWidget?: unknown };
        expect("defaultDisplayWidget" in out).toBe(false);
        expect(out.defaultInputWidget.widgetType).toBe("FieldWidgetType.62bab7138aa7ae27d6c61e85");
        expect(out.defaultInputWidget.configuration).toEqual({ step: 1 });
    });

    it("rotates designer tempHids to stable local hids, once per rotation map", () => {
        const rotation = new Map<string, string>();
        const first = serializeEntry(entry({ _hid: "__tmp_1" }), rotation) as unknown as { _hid: string };
        const second = serializeEntry(entry({ _hid: "__tmp_1" }), rotation) as unknown as { _hid: string };
        expect(first._hid.startsWith("__tmp_")).toBe(false);
        expect(second._hid).toBe(first._hid);
    });

    it("walks nested items and group members", () => {
        const member = entry({ name: "inner", defaultValue: null });
        const out = serializeEntry(
            entry({ fieldType: "multiple", items: entry({ fieldType: "document", fields: { inner: member } }) }),
            new Map(),
        ) as unknown as { items: { fields: { inner: Record<string, unknown> } } };
        expect("defaultValue" in out.items.fields.inner).toBe(false);
        expect(out.items.fields.inner.name).toBe("inner");
    });

    it("does not mutate its input", () => {
        const input = entry({ defaultValue: null });
        serializeEntry(input, new Map());
        expect((input as unknown as Record<string, unknown>).defaultValue).toBeNull();
    });
});
