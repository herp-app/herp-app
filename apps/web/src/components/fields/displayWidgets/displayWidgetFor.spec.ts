import { describe, expect, it } from "vitest";
import type { IField } from "herp-types";
import fieldDisplayWidgets from "./index";
import FieldReferenceUsers from "./reference/FieldReferenceUsers";
import FieldMultipleTextDisplay from "./multiple/FieldMultipleTextDisplay";
import { getAppDisplayWidget } from "../appWidgets/AppWidgetDisplay";
import { displayWidgetFor } from "./displayWidgetFor";
import { refineListDisplayWidget, resolveDefaultDisplayWidget } from "./resolveDefaultDisplayWidget";

/**
 * @file Which display widget a field gets: its type's default, a list's default by its items'
 * type, and above both the widget its configuration names, on a list of any item type. The list
 * default is also what an app widget falls back to when its bundle cannot be shown.
 */
const APP_WIDGET = "FieldWidgetType.6af43532ca6cf70b30b86064";
const MULTIPLE_DEFAULT = "FieldWidgetType.6283a677b7f8f87363a48597";
const MULTIPLE_TEXT = "FieldWidgetType.6a0000000000000000000085";

function listOf(items: Record<string, unknown> | string): IField {
    return {
        _hid: "Field__multiple.6af3210aed10f0925023daea", type: "field", fieldType: "multiple", bundle: "", name: "list", label: "List",
        items,
    } as unknown as IField;
}

const stringList = listOf({ _hid: "Field__string.6af3210ade780e0bec7848a8", type: "field", fieldType: "string", bundle: "", name: "item", label: "Item" });
const assetList = listOf({ _hid: "Field__asset.6af3210ade780e0bec7848a9", type: "field", fieldType: "asset", bundle: "", name: "item", label: "Item" });
const documentList = listOf({ _hid: "Field__document.6af3210ade780e0bec7848aa", type: "field", fieldType: "document", bundle: "", name: "item", label: "Item", fields: [] });
const userList = listOf({
    _hid: "Field__reference.6af3210ade780e0bec7848ab", type: "field", fieldType: "reference", bundle: "", name: "item", label: "Item",
    reference: { type: "Content__system__users" },
});

describe("displayWidgetFor", () => {
    it("gives a list of strings the app widget its configuration names", () => {
        expect(displayWidgetFor(stringList, APP_WIDGET)).toBe(getAppDisplayWidget(APP_WIDGET));
    });

    it("gives a list of assets the app widget its configuration names", () => {
        expect(displayWidgetFor(assetList, APP_WIDGET)).toBe(getAppDisplayWidget(APP_WIDGET));
    });

    it("gives a list of user references the app widget its configuration names", () => {
        expect(displayWidgetFor(userList, APP_WIDGET)).toBe(getAppDisplayWidget(APP_WIDGET));
    });

    it("gives a list of strings a core widget its configuration names", () => {
        expect(displayWidgetFor(stringList, MULTIPLE_TEXT)).toBe(FieldMultipleTextDisplay);
    });

    it("gives a list of documents the app widget its configuration names", () => {
        expect(displayWidgetFor(documentList, APP_WIDGET)).toBe(getAppDisplayWidget(APP_WIDGET));
    });

    it("gives a list of strings without a widget the string list default", () => {
        expect(displayWidgetFor(stringList, undefined)).toBe(fieldDisplayWidgets.FieldMultipleStringDefault);
    });

    it("keeps the string list default under the core multiple default widget", () => {
        expect(displayWidgetFor(stringList, MULTIPLE_DEFAULT)).toBe(fieldDisplayWidgets.FieldMultipleStringDefault);
    });

    it("gives a list of assets without a widget the asset list default", () => {
        expect(displayWidgetFor(assetList, undefined)).toBe(fieldDisplayWidgets.FieldMultipleAssetDefault);
    });

    it("gives a list of user references without a widget the users widget", () => {
        expect(displayWidgetFor(userList, undefined)).toBe(FieldReferenceUsers);
    });

    it("gives a list of documents without a widget the generic list widget", () => {
        expect(displayWidgetFor(documentList, undefined)).toBe(fieldDisplayWidgets.FieldMultipleDefault);
    });

    it("gives a list whose items are not populated the generic list widget", () => {
        expect(displayWidgetFor(listOf("Field__string.6af3210ade780e0bec7848a8"), undefined)).toBe(fieldDisplayWidgets.FieldMultipleDefault);
    });

    it("gives a single field its type default", () => {
        const single = { _hid: "Field__number.6af3210ade780e0bec7848ac", type: "field", fieldType: "number", bundle: "", name: "n", label: "N" } as unknown as IField;
        expect(displayWidgetFor(single, undefined)).toBe(fieldDisplayWidgets.FieldNumberDefault);
    });
});

describe("refineListDisplayWidget", () => {
    const fallbackOf = (field: IField) => refineListDisplayWidget(resolveDefaultDisplayWidget(field), field);

    it("gives the fallback of a list the list default of its items' type", () => {
        expect(fallbackOf(stringList)).toBe(fieldDisplayWidgets.FieldMultipleStringDefault);
        expect(fallbackOf(assetList)).toBe(fieldDisplayWidgets.FieldMultipleAssetDefault);
        expect(fallbackOf(userList)).toBe(FieldReferenceUsers);
    });

    it("keeps the generic list widget for items without a list default", () => {
        expect(fallbackOf(documentList)).toBe(fieldDisplayWidgets.FieldMultipleDefault);
        expect(fallbackOf(listOf("Field__string.6af3210ade780e0bec7848a8"))).toBe(fieldDisplayWidgets.FieldMultipleDefault);
    });

    it("leaves every widget but the generic list widget as it is", () => {
        expect(refineListDisplayWidget(FieldMultipleTextDisplay, stringList)).toBe(FieldMultipleTextDisplay);
        expect(refineListDisplayWidget(getAppDisplayWidget(APP_WIDGET), userList)).toBe(getAppDisplayWidget(APP_WIDGET));
    });
});
