import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as root from "../types.js";
import {
    CONTENT_TYPE_ROOT,
    CONTENT_TYPE_SEPARATOR,
    FIELD_TYPE_ROOT,
    HID_HEX_PATTERN,
    HID_PATTERN,
    TYPE_SEPARATOR,
    asHid,
    contentTypeOf,
    fieldTypeOf,
    getHid,
    hidHex,
    hidPattern,
    hidType,
    isHid,
    isHidHex,
    isHidOfType,
    joinType,
    parseContentHid,
    parseContentType,
    toHid,
    typeFamilyOf,
    typeMemberOf,
    typeOfHidOrType,
} from "./index.js";
import type { Hid } from "./index.js";

/**
 * @file Covers the hid module. It tests the hid shape, its builder and readers, the family and the
 * member of a type, field types, content types and `getHid`. The edge cases are part of it, such as
 * `Field__x`, `Content__a__b`, `Item.`, `__x`, uppercase or lowercase and the wrong length. It also
 * checks that the package root exports the same functions.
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

    describe("HID_HEX_PATTERN / isHidHex", () => {
        it("accepts exactly 24 lowercase hex digits", () => {
            assert.equal(isHidHex(HEX), true);
            assert.equal(isHidHex("000000000000000000000000"), true);
            assert.equal(HID_HEX_PATTERN.test(HEX), true);
            assert.equal(HID_HEX_PATTERN.source, "^[0-9a-f]{24}$");
            assert.equal(HID_HEX_PATTERN.flags, "", "no global flag, so test() keeps no state");
        });

        it("rejects the wrong length, uppercase hex, a whole hid and surrounding text", () => {
            assert.equal(isHidHex(HEX.slice(1)), false, "23 digits");
            assert.equal(isHidHex(`${HEX}0`), false, "25 digits");
            assert.equal(isHidHex(HEX.toUpperCase()), false, "uppercase hex");
            assert.equal(isHidHex(`${HEX.slice(0, 23)}g`), false, "non-hex digit");
            assert.equal(isHidHex(`Entity.${HEX}`), false, "a whole hid");
            assert.equal(isHidHex(` ${HEX}`), false);
            assert.equal(isHidHex(`${HEX}\n`), false, "a trailing newline");
            assert.equal(isHidHex(""), false);
        });

        it("rejects non-strings", () => {
            assert.equal(isHidHex(undefined), false);
            assert.equal(isHidHex(null), false);
            assert.equal(isHidHex(42), false);
            assert.equal(isHidHex({ toString: () => HEX }), false);
        });

        it("is the id part of HID_PATTERN", () => {
            for (const value of [HEX, HEX.toUpperCase(), HEX.slice(1), `${HEX}0`, "", "x", `${HEX}\n`]) {
                assert.equal(isHidHex(value), isHid(`Entity.${value}`), value);
            }
        });

        it("reads like the hand-written hex checks before it", () => {
            // The api checked a hex id part with these two regexes before isHidHex.
            const before = [/^[0-9a-f]{24}$/, /^[a-f0-9]{24}$/];
            const table = [HEX, HEX.toUpperCase(), HEX.slice(1), `${HEX}0`, `${HEX.slice(0, 23)}g`, `Entity.${HEX}`, ` ${HEX}`, `${HEX}\n`, `\n${HEX}`, ""];
            for (const value of table) {
                for (const pattern of before) {
                    assert.equal(isHidHex(value), pattern.test(value), `${pattern.source} ${JSON.stringify(value)}`);
                }
            }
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

    describe("toHid", () => {
        it("joins a type and an id part with a dot", () => {
            assert.equal(toHid("Entity", HEX), `Entity.${HEX}`);
            assert.equal(toHid("Field__string", HEX), `Field__string.${HEX}`);
            assert.equal(toHid(contentTypeOf("a", "b"), HEX), `Content__a__b.${HEX}`);
            assert.equal(isHid(toHid("Entity", HEX)), true);
        });

        it("checks nothing", () => {
            assert.equal(toHid("", ""), ".");
            assert.equal(toHid("Item", ""), "Item.");
            assert.equal(toHid("", HEX), `.${HEX}`);
            assert.equal(toHid("field", HEX.toUpperCase()), `field.${HEX.toUpperCase()}`);
            assert.equal(toHid("A.B", "c.d"), "A.B.c.d");
            assert.equal(toHid("Item", "1"), "Item.1");
        });

        it("reads back with hidType and hidHex", () => {
            for (const [type, hex] of [["Entity", HEX], ["Content__a__b", HEX], ["Item", "1"], ["x", ""]] as const) {
                const hid = toHid(type, hex);
                assert.equal(hidType(hid), type);
                assert.equal(hidHex(hid), hex);
                assert.equal(typeOfHidOrType(hid), type);
            }
        });

        it("builds like the template literal before it", () => {
            for (const [type, hex] of [["Entity", HEX], ["", ""], ["A.B", "c"], ["T", "x.y"]] as const) {
                assert.equal(toHid(type, hex), `${type}.${hex}`);
                assert.equal(toHid(type, hex), type + "." + hex);
            }
        });

        it("brands the result with the type", () => {
            const hid: Hid<"Entity"> = toHid("Entity", HEX);
            assert.equal(isHidOfType(hid, "Entity"), true);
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

    describe("typeMemberOf", () => {
        const table = ["Field__string", "Field__", "Field___x", "Field____x", "Content__a__b", "Content__a", "Entity", "Field_string", "_Field__x", "__x", "___x", "__", "_", "", "a__b.c", ".__x", "x.__y", "xField__y", "xContent__a__b"];

        it("is everything after the first separator", () => {
            assert.equal(typeMemberOf("Field__string"), "string");
            assert.equal(typeMemberOf("Content__a__b"), "a__b");
            assert.equal(typeMemberOf("Content__a"), "a");
            assert.equal(typeMemberOf("Field__"), "", "a family with an empty member");
            assert.equal(typeMemberOf("Field___x"), "_x", "the first separator wins");
            assert.equal(typeMemberOf("a__b.c"), "b.c", "a hid is not read first");
        });

        it("is undefined without a separator or without a family", () => {
            assert.equal(typeMemberOf("Entity"), undefined);
            assert.equal(typeMemberOf("Field_string"), undefined);
            assert.equal(typeMemberOf("__x"), undefined);
            assert.equal(typeMemberOf("___x"), undefined);
            assert.equal(typeMemberOf("__"), undefined);
            assert.equal(typeMemberOf(""), undefined);
        });

        it("is set exactly when typeFamilyOf is set, and both join back to the type", () => {
            for (const value of table) {
                const family = typeFamilyOf(value);
                const member = typeMemberOf(value);
                assert.equal(member === undefined, family === undefined, value);
                if (family !== undefined && member !== undefined) {
                    assert.equal(joinType(family, member), value, value);
                }
            }
        });

        it("reads like a family check by startsWith and a slice after it", () => {
            // The api read a content collection name and a field type name this way before.
            for (const root of [CONTENT_TYPE_ROOT, FIELD_TYPE_ROOT]) {
                const prefix = `${root}__`;
                for (const value of table) {
                    assert.equal(typeFamilyOf(value) === root, value.startsWith(prefix), `${root} ${value}`);
                    if (value.startsWith(prefix)) {
                        assert.equal(typeMemberOf(value), value.substring(prefix.length), `${root} ${value}`);
                    }
                }
            }
        });
    });

    describe("joinType", () => {
        it("joins a family and its members with the type separator", () => {
            assert.equal(joinType("Version", "crm", "customers"), "Version__crm__customers");
            assert.equal(joinType("Comment", "crm", "customers"), "Comment__crm__customers");
            assert.equal(joinType(CONTENT_TYPE_ROOT, "crm"), "Content__crm", "a bundle-level content type");
            assert.equal(joinType(FIELD_TYPE_ROOT, "multiple", "items"), "Field__multiple__items");
        });

        it("is the family alone without members", () => {
            assert.equal(joinType("Entity"), "Entity");
            assert.equal(joinType(""), "");
        });

        it("checks nothing and keeps empty parts", () => {
            assert.equal(joinType("Field", ""), "Field__");
            assert.equal(joinType("", "x"), "__x");
            assert.equal(joinType("a.b", "c__d"), "a.b__c__d");
        });

        it("builds the same types as contentTypeOf and fieldTypeOf", () => {
            for (const [bundle, entity] of [["a", "b"], ["his_website", "product"], ["shop", "order__line"], ["", ""]] as const) {
                assert.equal(joinType(CONTENT_TYPE_ROOT, bundle, entity), contentTypeOf(bundle, entity));
            }
            for (const fieldType of ["string", "multiple", "", "_x"]) {
                assert.equal(joinType(FIELD_TYPE_ROOT, fieldType), fieldTypeOf(fieldType));
            }
        });
    });

    describe("FIELD_TYPE_ROOT / fieldTypeOf", () => {
        it("prefixes a field type name with the field family", () => {
            assert.equal(FIELD_TYPE_ROOT, "Field");
            assert.equal(fieldTypeOf("string"), "Field__string");
            assert.equal(fieldTypeOf("referenceBackwards"), "Field__referenceBackwards");
            assert.equal(fieldTypeOf(""), "Field__", "the name is not checked");
        });

        it("builds like the concatenation before it", () => {
            for (const fieldType of ["string", "multiple", "", "a__b", "x.y"]) {
                assert.equal(fieldTypeOf(fieldType), "Field__" + fieldType);
                assert.equal(fieldTypeOf(fieldType), `Field__${fieldType}`);
            }
        });

        it("reads back with typeFamilyOf and typeMemberOf", () => {
            for (const fieldType of ["string", "multiple__items", "", "_x"]) {
                assert.equal(typeFamilyOf(fieldTypeOf(fieldType)), FIELD_TYPE_ROOT);
                assert.equal(typeMemberOf(fieldTypeOf(fieldType)), fieldType);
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
        it("are reachable from the package root", () => {
            for (const name of ["HID_HEX_PATTERN", "HID_PATTERN", "asHid", "contentTypeOf", "fieldTypeOf", "getHid", "hidHex", "hidPattern", "hidType", "isHid", "isHidHex", "isHidOfType", "joinType", "parseContentHid", "parseContentType", "toHid", "typeFamilyOf", "typeMemberOf", "typeOfHidOrType", "CONTENT_TYPE_ROOT", "CONTENT_TYPE_SEPARATOR", "FIELD_TYPE_ROOT", "TYPE_SEPARATOR"] as const) {
                assert.ok(name in root, `root exports ${name}`);
            }
            assert.equal(root.isHidOfType, isHidOfType);
            assert.equal(root.typeFamilyOf, typeFamilyOf);
            assert.equal(root.toHid, toHid);
            assert.equal(root.isHidHex, isHidHex);
            assert.equal(root.HID_HEX_PATTERN, HID_HEX_PATTERN);
            assert.equal(root.typeMemberOf, typeMemberOf);
            assert.equal(root.joinType, joinType);
            assert.equal(root.fieldTypeOf, fieldTypeOf);
            assert.equal(root.FIELD_TYPE_ROOT, FIELD_TYPE_ROOT);
        });
    });
});
