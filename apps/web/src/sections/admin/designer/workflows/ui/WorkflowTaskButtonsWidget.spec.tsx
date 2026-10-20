import type { IFieldsInputWidgetProps, IWorkflowTaskButton } from "herp-types";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { TranslationProvider } from "../../../../../components/translation/Translation";
import { NodeEditProvider } from "./NodeEditContext";
import WorkflowTaskButtonsWidget from "./WorkflowTaskButtonsWidget";

/**
 * @file Unit tests of the task-buttons editor per task node: Ask user input offers the
 * "submits values" switch, Show information and Scan code do not — Scan code stores new custom
 * buttons as non-submitting, the semantics its node forces at runtime.
 */

function renderWidget(nodeTypeId: string, value: IWorkflowTaskButton[] | undefined) {
    const onChange = vi.fn<(next: unknown, path: string[]) => void>();
    const props = { value, onChange, path: ["buttons"] } as unknown as IFieldsInputWidgetProps<unknown>;
    render(
        <TranslationProvider enabled={false}>
            <NodeEditProvider nodeTypeId={nodeTypeId} config={{}}>
                <WorkflowTaskButtonsWidget {...props} />
            </NodeEditProvider>
        </TranslationProvider>,
    );
    return onChange;
}

const BUTTONS: IWorkflowTaskButton[] = [
    { key: "submit", submit: true },
    { key: "btn1", label: "No code", submit: false },
];

describe("WorkflowTaskButtonsWidget", () => {
    it("offers the submit switch per button on Ask user input", () => {
        renderWidget(WORKFLOW_NODE_TYPES.askUser, BUTTONS);
        expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    });

    it("hides the submit switch on Scan code and adds non-submitting buttons", () => {
        const onChange = renderWidget(WORKFLOW_NODE_TYPES.scanCode, BUTTONS);
        expect(screen.queryAllByRole("checkbox")).toHaveLength(0);

        fireEvent.click(screen.getByRole("button", { name: "Add button" }));

        expect(onChange).toHaveBeenCalledWith(
            [...BUTTONS, { key: "btn2", submit: false }],
            ["buttons"],
        );
    });

    it("keeps adding submitting buttons on Ask user input", () => {
        const onChange = renderWidget(WORKFLOW_NODE_TYPES.askUser, BUTTONS);

        fireEvent.click(screen.getByRole("button", { name: "Add button" }));

        expect(onChange).toHaveBeenCalledWith(
            [...BUTTONS, { key: "btn2", submit: true }],
            ["buttons"],
        );
    });

    it("hides the submit switch on Show information", () => {
        renderWidget(WORKFLOW_NODE_TYPES.showInformation, [{ key: "submit", submit: true }]);
        expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    });
});
