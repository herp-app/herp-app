import type { ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PageAreaTargetProvider, usePageAreaTargets } from "../../ui/section/PageAreaTargetContext";

/**
 * @file Spec that the fields of a page without a layout configuration do not see the page's
 * page-area targets: the form's and the display's field layer reset them (like `Layout` does for
 * everything inside it), so a layout nested in a field (a document widget's) never renders its page
 * areas or its sidebar rail into the page header or the page's rail.
 */

/** Shows which page-area targets a field sees: the host's, or none (reset). */
function Probe({ name }: { name: string }) {
    const targets = usePageAreaTargets();
    return <span data-testid={name}>{targets === null ? "reset" : "host"}</span>;
}

vi.mock("../forms/fieldsLayer/Field", () => ({
    default: ({ fieldName }: { fieldName: string }) => <Probe name={`form-${fieldName}`} />,
}));
vi.mock("../fields/FieldDisplay", () => ({
    default: ({ field }: { field: { name: string } }) => <Probe name={`display-${field.name}`} />,
}));
vi.mock("../forms/formContext/FormContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../forms/formContext/FormContext")>()),
    useFormLayouts: () => undefined,
}));

const { default: FieldsLayer } = await import("../forms/fieldsLayer/FieldsLayer");
const { default: DisplayFieldsLayer } = await import("../displays/DisplayFieldsLayer");

const SCHEMA = {
    address: { _hid: "Field__document.6526b7e0f1c2a3b4c5d6e720", type: "field", fieldType: "document", name: "address", label: "Address", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fields: {} },
} as unknown as ISchema;

/** The targets a page host offers: a header media place and the place of its sidebar rail. */
function inPage(node: ReactNode) {
    const targets = { headerMedia: document.createElement("div"), sidebarRail: document.createElement("div") };
    return render(<PageAreaTargetProvider value={targets}>{node}</PageAreaTargetProvider>);
}

afterEach(() => cleanup());

describe("page-area targets below a page without a layout", () => {
    it("are reset for the fields of a form without a layout configuration", () => {
        inPage(<FieldsLayer schema={SCHEMA} />);
        expect(screen.getByTestId("form-address").textContent).toBe("reset");
    });

    it("are reset for the fields of a display without layouts", () => {
        inPage(<DisplayFieldsLayer schema={SCHEMA} values={{ _hid: "Content__a__b.6526b7e0f1c2a3b4c5d6e721" } as IValues} />);
        expect(screen.getByTestId("display-address").textContent).toBe("reset");
    });
});
