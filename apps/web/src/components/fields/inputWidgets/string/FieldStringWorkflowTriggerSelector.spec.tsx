import type { IField, IFieldString, IFieldWidget, IValues, IWorkflow } from "herp-types";
import { FormValidationModes, WORKFLOW_NODE_TYPES } from "herp-types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import FieldStringWorkflowTriggerSelector from "./FieldStringWorkflowTriggerSelector";

/**
 * @file Spec of the workflow trigger selector: it reads the workflow from the field its option
 * names, is locked while none is chosen, shows nothing when the workflow has no keyed trigger and
 * no key is stored, offers the keyed triggers, and keeps a stored key the workflow no longer has
 * visible. Loading the workflow is mocked.
 */

const WORKFLOW_HID = "Workflow.6b08000000000000000000a1";

const form = vi.hoisted(() => ({
    useFormField: vi.fn((_path: string): { value: unknown } | undefined => undefined),
    useConfiguration: vi.fn((_path?: string, _options?: unknown): { data: unknown } => ({ data: undefined })),
}));

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock("../../../forms/fieldsLayer/FieldEditedUsersDefault", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../../../forms/formContext/FormContext", () => ({ useFormField: form.useFormField }));
vi.mock("../../../../utils/useConfiguration", () => ({ default: form.useConfiguration }));

type Props = Parameters<typeof FieldStringWorkflowTriggerSelector>[0];

const FIELD_HID = "Field__string.6b08000000000000000000b1";
const PATH = ["kind", "workflow", "trigger"];

function workflowWith(nodes: IWorkflow["nodes"]): IWorkflow {
    return { _hid: WORKFLOW_HID, type: "workflow", bundle: "Bundle.6b08000000000000000000a2", name: "w", label: "W", nodes } as IWorkflow;
}

/** The form holds this workflow reference (or none) and the workflow loads as given. */
function given(reference: unknown, workflow?: IWorkflow): void {
    form.useFormField.mockImplementation(() => (reference === undefined ? undefined : { value: reference }));
    form.useConfiguration.mockImplementation((path?: string) => ({ data: path ? workflow : undefined }));
}

function renderSelector(value: string | null = null, configuration: Record<string, unknown> = {}) {
    const field = {
        _hid: FIELD_HID,
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "trigger",
        label: "Trigger",
        fieldType: "string",
        optional: true,
    } as IField as IFieldString;
    const widget: IFieldWidget = {
        _hid: "FieldWidget.6b08000000000000000000c1",
        type: "fieldWidget",
        widgetType: "input",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "triggerSelector",
        label: "Trigger",
        configuration: { _hid: "", ...configuration } as IValues,
    };
    const props = {
        _hid: FIELD_HID,
        id: FIELD_HID,
        field,
        value,
        initialValue: value,
        path: PATH,
        schemaPath: PATH,
        touched: false,
        changed: false,
        error: "",
        errorShow: false,
        edits: [],
        focus: [],
        excluded: false,
        onChange: () => undefined,
        onBlur: () => undefined,
        onFocus: () => undefined,
        widget,
        formConfiguration: { mode: FormValidationModes.edit },
    } as unknown as Props;
    return render(<FieldStringWorkflowTriggerSelector {...props} />);
}

const KEYED = workflowWith([
    { id: "a", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "Start by hand", config: { key: "start" } },
    { id: "b", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "Try again", config: { key: "retry" } },
    { id: "c", nodeType: WORKFLOW_NODE_TYPES.triggerMenu, label: "From the menu", config: { key: "menu" } },
]);
const KEYLESS = workflowWith([{ id: "a", nodeType: WORKFLOW_NODE_TYPES.triggerManual, label: "Start by hand" }]);

describe("FieldStringWorkflowTriggerSelector", () => {
    beforeEach(() => {
        form.useFormField.mockReset();
        form.useConfiguration.mockReset();
    });

    it("is locked and loads nothing while no workflow is chosen", () => {
        given(undefined);
        renderSelector();

        expect(screen.getByRole("combobox").hasAttribute("disabled") || screen.getByRole("combobox").getAttribute("aria-disabled") === "true").toBe(true);
        expect(form.useConfiguration.mock.calls.every(([path]) => path === undefined)).toBe(true);
    });

    it("reads the workflow from the sibling by default and from the named field with the option", () => {
        given(WORKFLOW_HID, KEYED);
        renderSelector();
        expect(form.useFormField).toHaveBeenLastCalledWith("kind.workflow.workflow");
        expect(form.useConfiguration.mock.calls.at(-1)?.[0]).toBe(`/workflows/${WORKFLOW_HID}`);
    });

    it("reads the workflow from a path of the form root when the option names one", () => {
        given({ _hid: WORKFLOW_HID }, KEYED);
        renderSelector(null, { workflowField: "/startWorkflow" });
        expect(form.useFormField).toHaveBeenLastCalledWith("startWorkflow");
        expect(form.useConfiguration.mock.calls.at(-1)?.[0]).toBe(`/workflows/${WORKFLOW_HID}`);
    });

    it("shows nothing when the workflow has no keyed trigger and no key is stored", () => {
        given(WORKFLOW_HID, KEYLESS);
        const { container } = renderSelector();

        expect(screen.queryByRole("combobox")).toBeNull();
        expect(container.textContent).toBe("");
    });

    it("offers the keyed triggers of the source and shows the chosen one", () => {
        given(WORKFLOW_HID, KEYED);
        renderSelector("retry");

        const box = screen.getByRole("combobox");
        expect(box.hasAttribute("disabled")).toBe(false);
        expect(box.textContent).toContain("Try again");
        expect(box.textContent).not.toContain("From the menu");
    });

    it("offers the menu triggers when the option asks for that source", () => {
        given(WORKFLOW_HID, KEYED);
        renderSelector("menu", { source: "menu" });

        expect(screen.getByRole("combobox").textContent).toContain("From the menu");
    });

    it("keeps a stored key the workflow no longer has visible", () => {
        given(WORKFLOW_HID, KEYLESS);
        renderSelector("gone");

        expect(screen.getByRole("combobox").textContent).toContain("gone");
    });
});
