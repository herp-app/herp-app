import { describe, expect, it } from "vitest";
import { bindingsUpdate, pickerScopeOf, sameExpression, withoutDebugFallbacks } from "./bindingValues";

/**
 * @file Specs of reading and writing the bindings map and of the picker scope: a removed or
 * retargeted binding goes out as `null` (a keyValue update merges with the stored map), the
 * picker's diagnostic placeholder never becomes a bound value, expressions compare by meaning,
 * and the widget's configured scope narrows the form's scope instead of replacing it.
 */

describe("bindingsUpdate", () => {
    const stored = {
        _hid: "KeyValue.6aa7cd3c53cff15fc88f67a6",
        "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width": "{{context(hostContext:/attributes/breite)}}",
        "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height": "{{context(hostContext:/attributes/hoehe)}}",
    };

    it("keeps the bindings that remain and sends a removed one as null", () => {
        expect(bindingsUpdate(stored, [{ target: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width", expression: "{{context(hostContext:/attributes/breite)}}" }])).toEqual({
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width": "{{context(hostContext:/attributes/breite)}}",
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height": null,
        });
    });

    it("removes the old key of a retargeted binding", () => {
        expect(bindingsUpdate(stored, [
            { target: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width", expression: "{{context(hostContext:/attributes/breite)}}" },
            { target: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.gap", expression: "{{context(hostContext:/attributes/hoehe)}}" },
        ])).toEqual({
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width": "{{context(hostContext:/attributes/breite)}}",
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height": null,
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.gap": "{{context(hostContext:/attributes/hoehe)}}",
        });
    });

    it("writes nothing for a row without target or expression, and keeps removing what was removed before", () => {
        const earlier = { ...stored, "0.1/size.gap": null };
        expect(bindingsUpdate(earlier, [
            { target: "", expression: "{{context(hostContext:/qty)}}" },
            { target: "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width", expression: "  " },
        ])).toEqual({
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.width": null,
            "Item.aaaaaaaaaaaaaaaaaaaaaaaa/size.height": null,
            "0.1/size.gap": null,
        });
    });

    it("stays empty when there was nothing and nothing is bound", () => {
        expect(bindingsUpdate(null, [])).toBeNull();
        expect(bindingsUpdate({ _hid: "" }, [{ target: "", expression: "" }])).toBeNull();
        expect(bindingsUpdate(undefined, [{ target: "print.printFile", expression: "{{context(hostContext:/printFile;)}}" }])).toEqual({ "print.printFile": "{{context(hostContext:/printFile;)}}" });
    });
});

describe("withoutDebugFallbacks", () => {
    it("drops the placeholder the picker inserts by default", () => {
        expect(withoutDebugFallbacks("{{context(hostContext:/attributes.breite;defaultValue:Could not resolve hostContext:/attributes.breite )}}")).toBe("{{context(hostContext:/attributes.breite;)}}");
        expect(withoutDebugFallbacks("{{context(hostContext:/items;defaultValue:Could not resolve hostContext:/items ;count)}}")).toBe("{{context(hostContext:/items;;count)}}");
    });

    it("keeps a fallback the user chose and every other text", () => {
        const chosen = "{{context(hostContext:/qty;defaultValue:1)}}";
        const error = "{{context(hostContext:/qty;error:Quantity missing)}}";
        expect(withoutDebugFallbacks(chosen)).toBe(chosen);
        expect(withoutDebugFallbacks(error)).toBe(error);
        expect(withoutDebugFallbacks("Cut {{context(hostContext:/qty;defaultValue:Could not resolve hostContext:/qty )}} pieces of {{context(hostContext:/material;)}}"))
            .toBe("Cut {{context(hostContext:/qty;)}} pieces of {{context(hostContext:/material;)}}");
        expect(withoutDebugFallbacks("plain")).toBe("plain");
    });
});

describe("sameExpression", () => {
    it("compares expressions by meaning, not by spelling", () => {
        expect(sameExpression("{{context(hostContext:/attributes/breite)}}", "{{context(hostContext:/attributes/breite;)}}")).toBe(true);
        expect(sameExpression("{{context(hostContext:/attributes/breite)}}", "{{context(hostContext:/attributes/hoehe)}}")).toBe(false);
        expect(sameExpression("", "")).toBe(true);
        expect(sameExpression("a", "b")).toBe(false);
    });
});

describe("pickerScopeOf", () => {
    it("offers exactly the configured context keys", () => {
        const scope = pickerScopeOf(undefined, { contextKeys: ["hostContext"] });
        const allowed = (key: string) => (scope.contextKeys ?? []).some((re) => re.test(key));
        expect(allowed("hostContext")).toBe(true);
        expect(allowed("hostContextX")).toBe(false);
        expect(allowed("currentUser")).toBe(false);
    });

    it("narrows the form's scope instead of widening it", () => {
        const scope = pickerScopeOf({ contextKeys: [/^formValues$/, /^hostContext$/] }, { contextKeys: ["hostContext", "currentUser"] });
        const allowed = (key: string) => (scope.contextKeys ?? []).some((re) => re.test(key));
        expect(allowed("hostContext")).toBe(true);
        expect(allowed("currentUser")).toBe(false);
        expect(allowed("formValues")).toBe(false);
    });

    it("offers nothing when the configured keys and the form's scope share none", () => {
        const scope = pickerScopeOf({ contextKeys: [/^formValues$/] }, { contextKeys: ["hostContext"] });
        expect(scope.contextKeys?.length).toBeGreaterThan(0);
        expect((scope.contextKeys ?? []).some((re) => re.test("hostContext") || re.test("formValues"))).toBe(false);
    });

    it("keeps the form's scope when the widget configures none", () => {
        const formScope = { contextKeys: [/^hostContext$/], excludeContextKeys: [/^formValues$/], pillTypes: ["context" as const] };
        expect(pickerScopeOf(formScope, undefined)).toEqual(formScope);
        expect(pickerScopeOf(undefined, undefined)).toEqual({});
    });

    it("hides the form's and the widget's excluded keys, and offers the pill types both allow", () => {
        const scope = pickerScopeOf({ excludeContextKeys: [/^formValues$/], pillTypes: ["context", "date"] }, { excludeContextKeys: ["currentUser"], pillTypes: ["context", "config"] });
        expect((scope.excludeContextKeys ?? []).map((re) => [re.test("formValues"), re.test("currentUser")])).toEqual([[true, false], [false, true]]);
        expect(scope.pillTypes).toEqual(["context"]);
        expect(pickerScopeOf(undefined, { pillTypes: ["context"] }).pillTypes).toEqual(["context"]);
    });

    it("takes a key name literally", () => {
        const scope = pickerScopeOf(undefined, { contextKeys: ["a.b"] });
        expect((scope.contextKeys ?? []).some((re) => re.test("a.b"))).toBe(true);
        expect((scope.contextKeys ?? []).some((re) => re.test("axb"))).toBe(false);
    });
});
