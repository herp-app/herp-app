import type { ILayoutConfiguration, LayoutField } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "../../../test/util/test-utils";
import Layout from "./Layout";
import { WIDGET_DEBUG_KEY, widgetDebugLabel, widgetDebugTone } from "./WidgetDebugFrame";

/**
 * @file Specs of the widget test frame: with the switch `herp.debugWidgets` = "1" in the browser's
 * local storage every field placement of a layout gets a coloured frame with the field key and the
 * widget it renders, so the parts of a crowded card can be told apart while testing. Without the
 * switch nothing is wrapped.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const FIELD = "Field__string.000000000000000000000001";

const configuration: LayoutField = [{
    layout: {
        _hid: "Layout.000000000000000000000003", type: "layout", bundle: "", name: "l", label: "l",
        root: { id: "root", layout: "stack", elements: [{ slot: { id: "main" } }] },
    },
    slots: [{
        slotId: "main",
        element: { field: { fieldReference: FIELD } },
        widget: { _hid: "FieldWidget.000000000000000000000002", name: "livePriceInput" },
    }],
} as unknown as ILayoutConfiguration];

function renderLayout() {
    return render(<Layout configuration={configuration} elements={[{ hid: FIELD, key: "calculationResult", component: <span>widget body</span> }]} host="form" />);
}

describe("WidgetDebugFrame", () => {
    afterEach(() => {
        window.localStorage.removeItem(WIDGET_DEBUG_KEY);
    });

    it("names the field and the widget, the hid or the default when there is no name", () => {
        expect(widgetDebugLabel("calculationResult", { _hid: "FieldWidget.1", name: "livePriceInput" })).toBe("calculationResult · livePriceInput");
        expect(widgetDebugLabel("qty", "FieldWidget.6aa86747e7e4d019137cb852")).toBe("qty · FieldWidget.6aa86747e7e4d019137cb852");
        expect(widgetDebugLabel("qty", undefined)).toBe("qty · default");
    });

    it("gives the same widget the same colour", () => {
        expect(widgetDebugTone("a · priceInput")).toBe(widgetDebugTone("b · priceInput"));
    });

    it("frames a field placement with its label when the switch is on", () => {
        window.localStorage.setItem(WIDGET_DEBUG_KEY, "1");
        renderLayout();
        expect(screen.getByText("calculationResult · livePriceInput")).toBeTruthy();
        expect(screen.getByText("widget body")).toBeTruthy();
    });

    it("leaves the placement alone when the switch is off", () => {
        renderLayout();
        expect(screen.queryByText("calculationResult · livePriceInput")).toBeNull();
        expect(screen.getByText("widget body")).toBeTruthy();
    });
});
