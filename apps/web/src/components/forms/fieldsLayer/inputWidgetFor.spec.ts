import { describe, expect, it } from "vitest";
import type { IField } from "herp-types";
import fieldInputWidgets from "../../fields/inputWidgets";
import FieldMultipleFieldSelector from "../../fields/inputWidgets/string/FieldMultipleFieldSelector";
import { inputWidgetFor } from "./inputWidgetFor";

/**
 * @file Which input widget a field gets: its type's default, a list's default by its items' type,
 * and above both the widget its configuration names, also on a list whose items name none.
 */
const stringList = {
    _hid: "Field__multiple.6af3210aed10f0925023daea", type: "field", fieldType: "multiple", bundle: "", name: "outputFields", label: "Output Fields",
    items: { _hid: "Field__string.6af3210ade780e0bec7848a8", type: "field", fieldType: "string", bundle: "", name: "outputField", label: "Field" },
} as unknown as IField;

describe("inputWidgetFor", () => {
    it("gives a list of strings the list default by its items' type", () => {
        expect(inputWidgetFor(stringList, undefined)).toBe(fieldInputWidgets.FieldMultipleStringDefault);
    });

    it("gives a list the widget its configuration names, though its items name none", () => {
        expect(inputWidgetFor(stringList, "FieldWidgetType.6af43532ca6cf70b30b86064")).toBe(FieldMultipleFieldSelector);
    });
});
