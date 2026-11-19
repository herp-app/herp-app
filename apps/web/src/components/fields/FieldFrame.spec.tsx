import type { IFieldDocument, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

/**
 * @file Specs of the frame around an input widget: `card` draws a card, `fieldset` the group with the
 * label as its legend (no visible frame). There is no `none` any more: a value stored before
 * still gets the group. The document widget with `disableCard` sits in a group with a heading.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../forms/fieldsLayer/FieldsLayer", () => ({
    default: () => <span data-testid="inner-fields" />,
}));
vi.mock("../../utils/useConfiguration", () => ({
    default: () => ({ data: undefined }),
}));
vi.mock("../../sections/admin/designer/_shared/field/useResolved", () => ({
    useResolvedLayout: () => undefined,
}));

const { default: FieldFrame } = await import("./FieldFrame");
const { default: FieldDocumentDefault } = await import("./inputWidgets/document/FieldDocumentDefault");

type FrameMode = Parameters<typeof FieldFrame>[0]["mode"];

afterEach(() => cleanup());

describe("<FieldFrame>", () => {
    it("draws a card with label and description for `card`", () => {
        const { container } = render(<FieldFrame mode="card" label="Address" description="Where it goes"><span>body</span></FieldFrame>);
        expect(screen.getByText("Address").closest(".documentWrapper")).not.toBeNull();
        expect(screen.getByText("Where it goes")).toBeTruthy();
        expect(container.querySelector("fieldset")).toBeNull();
    });

    it("draws the group with the label as its legend for `fieldset`", () => {
        render(<FieldFrame mode="fieldset" label="Prices" required><span>body</span></FieldFrame>);
        const legend = screen.getByText("Prices").closest("legend");
        expect(legend).not.toBeNull();
        expect(legend?.closest("fieldset")?.getAttribute("data-variant")).toBe("field");
        expect(document.querySelector(".documentWrapper")).toBeNull();
    });

    it("hands the group variant to the fieldset", () => {
        render(<FieldFrame mode="fieldset" variant="group" label="Address"><span>body</span></FieldFrame>);
        expect(screen.getByText("Address").closest("fieldset")?.getAttribute("data-variant")).toBe("group");
    });

    it("draws the group for a former `none`", () => {
        render(<FieldFrame mode={"none" as unknown as FrameMode} label="Positions"><span>body</span></FieldFrame>);
        expect(screen.getByText("Positions").closest("legend")).not.toBeNull();
    });
});

describe("<FieldDocumentDefault>", () => {
    type Props = IFieldsInputWidgetProps<IValues, IFieldDocument, IFieldWidget<IValues>>;
    const field = {
        _hid: "Field__document.6526b7e0f1c2a3b4c5d6e730", type: "field", fieldType: "document", bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "address", label: "Address", fields: {},
    } as unknown as IFieldDocument;
    const propsWith = (configuration: Record<string, unknown>) => ({
        field, path: ["address"], value: {}, onChange: vi.fn(),
        widget: { _hid: "FieldWidget.6526b7e0f1c2a3b4c5d6e731", type: "fieldWidget", bundle: "b", name: "w", label: "W", widgetType: "FieldWidgetType.5e464570b8bb5fe826741c95", configuration },
    }) as unknown as Props;

    it("draws a card by default", () => {
        render(<FieldDocumentDefault {...propsWith({})} />);
        expect(screen.getByText("Address").closest(".documentWrapper")).not.toBeNull();
    });

    it("sits in a group with a heading when the card is disabled", () => {
        render(<FieldDocumentDefault {...propsWith({ disableCard: true })} />);
        const group = screen.getByText("Address").closest("fieldset");
        expect(group?.getAttribute("data-variant")).toBe("group");
        expect(document.querySelector(".documentWrapper")).toBeNull();
        expect(screen.getByTestId("inner-fields")).toBeTruthy();
    });
});
