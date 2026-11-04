import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as root from "../types.js";
import * as compat from "../Hid.js";
import {
    CONTENT_TYPE_ROOT,
    CONTENT_TYPE_SEPARATOR,
    HID_PATTERN,
    TYPE_SEPARATOR,
    asHid,
    contentTypeOf,
    getHid,
    hidHex,
    hidPattern,
    hidType,
    isHid,
    isHidOfType,
    parseContentHid,
    parseContentType,
    typeFamilyOf,
    typeOfHidOrType,
} from "./index.js";
import type { Hid } from "./index.js";

/**
 * @file Covers the hid module: the hid shape, its readers, the family of a type, content types and
 * `getHid`, including the edge cases (`Field__x`, `Content__a__b`, `Item.`, `__x`, uppercase/lowercase,
 * wrong length), and that the package root and the `Hid.js` compatibility entry export the same
 * functions.
 */

const HEX = "0123456789abcdef01234567";

describe("hid module", () => {
    describe("HID_PATTERN / isHid", () => {
        it("accepts a type prefix and a 24-digit lowercase hex id", () => {
            assert.equal(isHid(`Entity.${HEX}`), true);
            assert.equal(isHid(`Field__string.${HEX}`), true);
            assert.equal(isHid(`Content__a__b.${HEX}`), true);
            assert.equal(isHid(`Item.${HEX}`), true);
            assert.equal(isHid(`field.${HEX}`), true, "a lowercase type prefix is a hid");
            assert.equal(isHid(`T2.${HEX}`), true, "digits after the first letter are allowed");
            assert.equal(HID_PATTERN.test(`Entity.${HEX}`), true);
        });

        it("rejects the wrong length, uppercase hex and malformed prefixes", () => {
            assert.equal(isHid(`Entity.${HEX.slice(1)}`), false, "23 digits");
            assert.equal(isHid(`Entity.${HEX}0`), false, "25 digits");
            assert.equal(isHid(`Entity.${HEX.toUpperCase()}`), false, "uppercase hex");
            assert.equal(isHid(`Entity.${HEX.slice(0, 23)}g`), false, "non-hex digit");
            assert.equal(isHid("Item."), false, "no id part");
            assert.equal(isHid(`.${HEX}`), false, "no type prefix");
            assert.equal(isHid(`2Entity.${HEX}`), false, "prefix starting with a digit");
            assert.equal(isHid(`_Entity.${HEX}`), false, "prefix starting with an underscore");
            assert.equal(isHid(`Ent-ity.${HEX}`), false, "hyphen in the prefix");
            assert.equal(isHid(`Ent.ity.${HEX}`), false, "two dots");
            assert.equal(isHid(` Entity.${HEX}`), false, "surrounding whitespace");
            assert.equal(isHid("Entity"), false);
            assert.equal(isHid("1.2.3"), false);
            assert.equal(isHid(""), false);
        });

        it("rejects non-strings", () => {
            assert.equal(isHid(undefined), false);
            assert.equal(isHid(null), false);
            assert.equal(isHid(42), false);
            assert.equal(isHid({ _hid: `Entity.${HEX}` }), false);
        });
    });

    describe("hidPattern", () => {
        it("matches hids of exactly the given type", () => {
            const pattern = hidPattern("FieldWidget");
            assert.equal(pattern.test(`FieldWidget.${HEX}`), true);
            assert.equal(pattern.test(`FieldWidgetType.${HEX}`), false);
            assert.equal(pattern.test(`XFieldWidget.${HEX}`), false);
            assert.equal(pattern.test(`FieldWidgetX${HEX}`), false, "the dot is literal");
            assert.equal(pattern.test(`FieldWidget.${HEX.toUpperCase()}`), false);
            assert.equal(pattern.test(`FieldWidget.${HEX.slice(1)}`), false);
            assert.equal(pattern.source, String.raw`^FieldWidget\.[0-9a-f]{24}$`);
        });

        it("takes the type literally", () => {
            assert.equal(hidPattern("Content__a__b").test(`Content__a__b.${HEX}`), true);
            assert.equal(hidPattern("A.B").test(`A.B.${HEX}`), true);
            assert.equal(hidPattern("A.B").test(`AxB.${HEX}`), false);
        });
    });

    describe("hidType", () => {
        it("is the part before the first dot", () => {
            assert.equal(hidType(`Entity.${HEX}`), "Entity");
            assert.equal(hidType(`Field__x.${HEX}`), "Field__x");
            assert.equal(hidType(`Content__a__b.${HEX}`), "Content__a__b");
            assert.equal(hidType("Item."), "Item");
            assert.equal(hidType("a.b.c"), "a");
        });

        it("is empty without a dot or without a prefix", () => {
            assert.equal(hidType("Content__a__b"), "");
            assert.equal(hidType(`.${HEX}`), "");
            assert.equal(hidType(""), "");
        });
    });

    describe("hidHex", () => {
        it("is the part after the first dot", () => {
            assert.equal(hidHex(`Entity.${HEX}`), HEX);
            assert.equal(hidHex(`Content__a__b.${HEX}`), HEX);
            assert.equal(hidHex(`.${HEX}`), HEX);
            assert.equal(hidHex("Item."), "");
            assert.equal(hidHex("Entity.abc"), "abc", "the shape of the part is not checked");
        });

        it("is empty without a dot", () => {
            assert.equal(hidHex("Entity"), "");
            assert.equal(hidHex(""), "");
        });
    });

    describe("typeOfHidOrType", () => {
        it("is the hid's type, or the value itself when it has no id part", () => {
            assert.equal(typeOfHidOrType(`Entity.${HEX}`), "Entity");
            assert.equal(typeOfHidOrType(`Content__a__b.${HEX}`), "Content__a__b");
            assert.equal(typeOfHidOrType("Content__a__b"), "Content__a__b");
            assert.equal(typeOfHidOrType("Field__x"), "Field__x");
            assert.equal(typeOfHidOrType("Item."), "Item");
            assert.equal(typeOfHidOrType(`.${HEX}`), "");
            assert.equal(typeOfHidOrType(""), "");
        });

        it("reads like split('.')[0]", () => {
            for (const value of [`Entity.${HEX}`, "Entity", "", ".x", "a.b.c", "Item."]) {
                assert.equal(typeOfHidOrType(value), value.split(".")[0]);
            }
        });
    });

    describe("isHidOfType", () => {
        it("compares the type prefix", () => {
            assert.equal(isHidOfType(`Entity.${HEX}`, "Entity"), true);
            assert.equal(isHidOfType(`Content__a__b.${HEX}`, "Content__a__b"), true);
            assert.equal(isHidOfType(`Entity.${HEX}`, "Form"), false);
            assert.equal(isHidOfType(`Field__x.${HEX}`, "Field"), false);
            assert.equal(isHidOfType(`EntityX.${HEX}`, "Entity"), false);
        });

        it("checks only the prefix, not the id part", () => {
            assert.equal(isHidOfType("Item.", "Item"), true);
            assert.equal(isHidOfType("Entity.abc", "Entity"), true);
        });

        it("rejects non-strings and values without a type", () => {
            assert.equal(isHidOfType("Entity", "Entity"), false);
            assert.equal(isHidOfType(undefined, "Entity"), false);
            assert.equal(isHidOfType({ _hid: `Entity.${HEX}` }, "Entity"), false);
        });

        it("narrows to the branded type", () => {
            const value: unknown = `Entity.${HEX}`;
            if (isHidOfType(value, "Entity")) {
                const narrowed: Hid<"Entity"> = value;
                assert.equal(narrowed, `Entity.${HEX}`);
            }
        });
    });

    describe("asHid", () => {
        it("returns the string unchanged", () => {
            const hid: Hid<"Menu"> = asHid<"Menu">(`Menu.${HEX}`);
            assert.equal(hid, `Menu.${HEX}`);
            assert.equal(asHid("not a hid"), "not a hid");
        });
    });

    describe("typeFamilyOf", () => {
        it("is the segment before the first separator", () => {
            assert.equal(TYPE_SEPARATOR, "__");
            assert.equal(typeFamilyOf("Field__string"), "Field");
            assert.equal(typeFamilyOf("Content__a__b"), "Content");
            assert.equal(typeFamilyOf("Field__"), "Field", "a family with an empty member");
            assert.equal(typeFamilyOf("Field___x"), "Field", "the first separator wins");
            assert.equal(typeFamilyOf("a__b.c"), "a", "a hid is not read first");
        });

        it("is undefined without a separator or without a family", () => {
            assert.equal(typeFamilyOf("Entity"), undefined);
            assert.equal(typeFamilyOf("Field_string"), undefined, "a single underscore is no separator");
            assert.equal(typeFamilyOf("__x"), undefined);
            assert.equal(typeFamilyOf("___x"), undefined);
            assert.equal(typeFamilyOf("__"), undefined);
            assert.equal(typeFamilyOf(""), undefined);
        });

        it("reads like the config type registry's family match before it", () => {
            // Before `ConfigTypeRegistry.byPrefix` used typeFamilyOf, it took the part before the
            // first `__`, when that part was not empty.
            const before = (prefix: string): string | undefined => {
                const separator = prefix.indexOf("__");
                return separator <= 0 ? undefined : prefix.slice(0, separator);
            };
            const table = ["Field__string", "Field__", "Field___x", "Content__a__b", "Content__a", "Timeline__x", "Entity", "Field_string", "_Field__x", "__x", "___x", "__", "_", "", "a__b.c", ".__x", "x.__y"];
            for (const value of table) {
                assert.equal(typeFamilyOf(value), before(value), value);
            }
        });
    });

    describe("contentTypeOf", () => {
        it("joins root, bundle and entity with the generic type separator", () => {
            assert.equal(CONTENT_TYPE_SEPARATOR, TYPE_SEPARATOR);
            assert.equal(contentTypeOf("crm", "customers"), "Content__crm__customers");
            assert.equal(contentTypeOf("his_website", "product"), "Content__his_website__product");
            assert.equal(`${CONTENT_TYPE_ROOT}${CONTENT_TYPE_SEPARATOR}a`, "Content__a");
        });

        it("round-trips with parseContentType", () => {
            for (const [bundle, entity] of [["a", "b"], ["his_website", "product"], ["shop", "order__line"]] as const) {
                assert.deepEqual(parseContentType(contentTypeOf(bundle, entity)), { bundle, entity });
            }
        });
    });

    describe("parseContentType", () => {
        it("reads bundle and entity of a content type", () => {
            assert.deepEqual(parseContentType("Content__a__b"), { bundle: "a", entity: "b" });
            assert.deepEqual(parseContentType("Content__his_website__product"), { bundle: "his_website", entity: "product" });
        });

        it("keeps an entity name containing __ whole", () => {
            assert.deepEqual(parseContentType("Content__shop__order__line"), { bundle: "shop", entity: "order__line" });
        });

        it("does not strip an id part", () => {
            assert.deepEqual(parseContentType(`Content__a__b.${HEX}`), { bundle: "a", entity: `b.${HEX}` });
        });

        it("is undefined for anything that is not a content type", () => {
            assert.equal(parseContentType("Field__x"), undefined);
            assert.equal(parseContentType("Field__a__b"), undefined);
            assert.equal(parseContentType("Content"), undefined);
            assert.equal(parseContentType("Content__a"), undefined, "bundle wildcard");
            assert.equal(parseContentType("content__a__b"), undefined, "the root is case-sensitive");
            assert.equal(parseContentType("Entity"), undefined);
            assert.equal(parseContentType(""), undefined);
        });

        it("does not reject empty segments", () => {
            assert.deepEqual(parseContentType("Content____b"), { bundle: "", entity: "b" });
            assert.deepEqual(parseContentType("Content__a__"), { bundle: "a", entity: "" });
        });
    });

    describe("parseContentHid", () => {
        it("reads bundle and entity of a content hid", () => {
            assert.deepEqual(parseContentHid(`Content__a__b.${HEX}`), { bundle: "a", entity: "b" });
            assert.deepEqual(parseContentHid(`Content__shop__order__line.${HEX}`), { bundle: "shop", entity: "order__line" });
            assert.deepEqual(parseContentHid("Content__a__b.not-hex"), { bundle: "a", entity: "b" }, "the id part is not checked");
        });

        it("reads a value without an id part as a bare content type", () => {
            assert.deepEqual(parseContentHid("Content__a__b"), { bundle: "a", entity: "b" });
        });

        it("is undefined for other hids", () => {
            assert.equal(parseContentHid(`Field__x.${HEX}`), undefined);
            assert.equal(parseContentHid(`Item.${HEX}`), undefined);
            assert.equal(parseContentHid("Item."), undefined);
            assert.equal(parseContentHid(`Content__a.${HEX}`), undefined);
            assert.equal(parseContentHid(`.${HEX}`), undefined);
            assert.equal(parseContentHid(""), undefined);
        });
    });

    describe("getHid", () => {
        it("returns a string as is, unchecked", () => {
            assert.equal(getHid(`Menu.${HEX}`), `Menu.${HEX}`);
            assert.equal(getHid("anything"), "anything");
            assert.equal(getHid(""), "");
        });

        it("reads the _hid of a populated record, recursively", () => {
            assert.equal(getHid({ _hid: `Menu.${HEX}` }), `Menu.${HEX}`);
            assert.equal(getHid({ _hid: { _hid: `Menu.${HEX}` }, name: "x" }), `Menu.${HEX}`);
        });

        it("is empty for shapes without a hid", () => {
            assert.equal(getHid(null), "");
            assert.equal(getHid(undefined), "");
            assert.equal(getHid(42), "");
            assert.equal(getHid(true), "");
            assert.equal(getHid({}), "");
            assert.equal(getHid({ _hid: 42 }), "");
            assert.equal(getHid({ _hid: null }), "");
            assert.equal(getHid({ _hid: {} }), "");
            assert.equal(getHid([`Menu.${HEX}`]), "", "an array is no reference");
            assert.equal(getHid(new String(`Menu.${HEX}`)), "", "a String object is no hid string");
        });

        it("does not loop on a record that is its own _hid", () => {
            const self: { _hid?: unknown } = {};
            self._hid = self;
            assert.equal(getHid(self), "");
        });
    });

    describe("exports", () => {
        it("are reachable from the package root and the Hid.js compatibility entry", () => {
            for (const name of ["HID_PATTERN", "asHid", "contentTypeOf", "getHid", "hidHex", "hidPattern", "hidType", "isHid", "isHidOfType", "parseContentHid", "parseContentType", "typeFamilyOf", "typeOfHidOrType", "CONTENT_TYPE_ROOT", "CONTENT_TYPE_SEPARATOR", "TYPE_SEPARATOR"] as const) {
                assert.ok(name in root, `root exports ${name}`);
                assert.equal(root[name], compat[name], `root and Hid.js export the same ${name}`);
            }
            assert.equal(root.isHidOfType, isHidOfType);
            assert.equal(root.typeFamilyOf, typeFamilyOf);
        });
    });
});
