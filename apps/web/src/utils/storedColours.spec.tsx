import type { IElementBadgeVariant, IFieldBoolean, IFieldEnumeration, IFieldsDisplayDefaultConfiguration, IFieldString, IFieldWidget } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import FieldBooleanDefault from "../components/fields/displayWidgets/boolean/FieldBooleanDefault";
import FieldStringColor from "../components/fields/displayWidgets/string/FieldStringColor";
import { EnumerationChip } from "../components/fields/displayWidgets/enumeration/EnumerationChip";
import { enumerationItemMarker } from "../components/fields/EnumerationItemMarker";
import LayoutBadge from "../components/layout/LayoutBadge";
import { personaColorValue } from "../components/app/PersonaSwitcher";

/**
 * @file Tests of every web place that shows a stored colour: the boolean display, the colour display,
 * the enumeration chip and item marker, the layout badge and the persona colour. Each shows a herp-ui
 * colour, a semantic name and an older MUI name in the token colour of its herp-ui colour, and a value
 * that is no colour never reaches a style (they all go through `utils/colorValue`).
 */

vi.mock("../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

vi.mock("../app/dataContext/useDataContextResolver", () => ({
    default: () => ({ resolved: undefined }),
}));

afterEach(() => cleanup());

const display = {} as IFieldsDisplayDefaultConfiguration;

const booleanField = { _hid: "Field__boolean.65f000000000000000000030", type: "field", fieldType: "boolean", name: "done", label: "Done" } as unknown as IFieldBoolean;
const stringField = { _hid: "Field__string.65f000000000000000000031", type: "field", fieldType: "string", name: "color", label: "Color" } as unknown as IFieldString;

function widgetWith(configuration: Record<string, unknown>): IFieldWidget {
    return { _hid: "FieldWidget.65f000000000000000000032", type: "fieldWidget", name: "w", widgetType: "x", configuration } as unknown as IFieldWidget;
}

function enumerationWith(color: string): IFieldEnumeration {
    return {
        _hid: "Field__enumeration.65f000000000000000000033", type: "field", fieldType: "enumeration", name: "state", label: "State",
        items: { open: { label: "Open", color } },
    } as unknown as IFieldEnumeration;
}

/** The herp-ui chip root around a label. */
function chipOf(label: string): HTMLElement {
    const root = screen.getByText(label).closest("[data-variant]");
    if (!root) throw new Error(`no chip for ${label}`);
    return root as HTMLElement;
}

describe("boolean display", () => {
    it("tints the value in the token colour of its herp-ui colour", () => {
        const { container } = render(<FieldBooleanDefault value={true} field={booleanField} widget={widgetWith({ trueColor: "orange" })} display={display} />);
        const value = container.querySelector("[data-tinted]") as HTMLElement | null;
        expect(value?.style.getPropertyValue("--boolean-color")).toBe("var(--herp-color-accent-amber-fill)");
    });

    it("does not tint the value with a colour that is no colour", () => {
        const { container } = render(<FieldBooleanDefault value={true} field={booleanField} widget={widgetWith({ trueColor: "crimson" })} display={display} />);
        expect(container.querySelector("[data-tinted]")).toBeNull();
    });
});

describe("colour display", () => {
    it("fills the swatch with the token colour of a semantic name", () => {
        render(<FieldStringColor value="info" field={stringField} widget={widgetWith({})} display={display} />);
        expect(screen.getByTitle("info").style.getPropertyValue("--swatch-color")).toBe("var(--herp-color-accent-primary-fill)");
    });

    it("leaves the swatch empty for a value that is no colour", () => {
        render(<FieldStringColor value="#000;}body{x" field={stringField} widget={widgetWith({})} display={display} />);
        expect(screen.getByTitle("#000;}body{x").style.getPropertyValue("--swatch-color")).toBe("");
    });
});

describe("enumeration chip and marker", () => {
    it("shows an older MUI name in its herp-ui colour", () => {
        render(<EnumerationChip field={enumerationWith("deepOrange")} itemKey="open" translate={(text) => text} />);
        expect(chipOf("Open").getAttribute("data-accent")).toBe("red");
        const { container } = render(<>{enumerationItemMarker(enumerationWith("deepOrange"), "open")}</>);
        expect((container.firstElementChild as HTMLElement).style.getPropertyValue("--marker-color")).toBe("var(--herp-color-accent-red-fill)");
    });

    it("shows the default chip and no marker for a colour that is no colour", () => {
        render(<EnumerationChip field={enumerationWith("#000;}body{x")} itemKey="open" translate={(text) => text} />);
        const chip = chipOf("Open");
        expect(chip.hasAttribute("data-accent") || chip.hasAttribute("data-picked")).toBe(false);
        expect(enumerationItemMarker(enumerationWith("#000;}body{x"), "open")).toBeUndefined();
    });
});

describe("layout badge", () => {
    it("shows an older MUI name in its herp-ui colour", () => {
        render(<LayoutBadge badge={{ text: "New", color: "blue" } as IElementBadgeVariant} />);
        expect(chipOf("New").getAttribute("data-accent")).toBe("primary");
    });

    it("shows the default chip for a colour that is no colour", () => {
        render(<LayoutBadge badge={{ text: "New", color: "constructor" } as IElementBadgeVariant} />);
        const chip = chipOf("New");
        expect(chip.hasAttribute("data-accent") || chip.hasAttribute("data-picked")).toBe(false);
    });
});

describe("persona colour", () => {
    it("is the token colour of its herp-ui colour, grey without a colour", () => {
        expect(personaColorValue("info")).toBe("var(--herp-color-accent-primary-fill)");
        expect(personaColorValue("deepOrange")).toBe("var(--herp-color-accent-red-fill)");
        expect(personaColorValue("#1a2b3c")).toBe("#1a2b3c");
        expect(personaColorValue(undefined)).toBe("var(--herp-color-accent-grey-fill)");
        expect(personaColorValue("crimson")).toBe("var(--herp-color-accent-grey-fill)");
    });
});
