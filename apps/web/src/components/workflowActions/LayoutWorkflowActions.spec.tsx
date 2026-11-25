// @vitest-environment jsdom
import type { IWorkflowMenuTrigger } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * @file Specs of the `workflowActions` layout element: it asks for the menu triggers of the entity
 * of the record in the data context and shows one button per trigger in the order they arrive,
 * with a heading before each group. A press starts that trigger for the record. The tooltip is the
 * trigger's description, or the reason while the button is locked. Without a record or without
 * triggers it shows nothing and tells its layout that it is empty. Its settings show links instead of
 * buttons, only one group, or leave workflows out; nothing left counts as empty.
 */

const RECORD = "Content__ordermanagement__inquiry.6b03a00000000000000000b1";
const WORKFLOW_A = "Workflow.6b03a00000000000000000b2";
const WORKFLOW_B = "Workflow.6b03a00000000000000000b3";

type TriggerState = { isWorkflowAction: boolean; visible: boolean; disabled: boolean; running: boolean; status: string; tooltip: string; start: () => void };

const state = vi.hoisted(() => ({
    record: "",
    list: undefined as undefined | { data: IWorkflowMenuTrigger[]; length: number },
    paths: [] as Array<string | undefined>,
    starts: [] as Array<{ workflow?: string; trigger?: string; record?: string }>,
    triggerState: {} as Record<string, Partial<TriggerState>>,
    setEmpty: [] as boolean[],
}));

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../timeline/useTimeline", () => ({ useHostRecordHid: () => state.record }));
vi.mock("../../utils/useConfiguration", () => ({
    default: (path: string | undefined) => {
        state.paths.push(path);
        return { data: path ? state.list : undefined, error: null };
    },
}));
vi.mock("../menus/useWorkflowMenuTrigger", () => ({
    useWorkflowTrigger: (target: { workflow?: string; trigger?: string }, record?: string): TriggerState => ({
        isWorkflowAction: true, visible: true, disabled: false, running: false, status: "idle", tooltip: "",
        start: () => { state.starts.push({ ...target, record }); },
        ...state.triggerState[target.trigger ?? ""],
    }),
}));
vi.mock("../menus/WorkflowTriggerStatusIcon", () => ({ default: ({ status }: { status: string }) => <span data-testid="status">{status}</span> }));
vi.mock("../layout/LayoutEmptyContent", () => ({
    useLayoutEmptyContent: () => ({ hiding: false, empty: false, setEmpty: (empty: boolean) => { state.setEmpty.push(empty); } }),
}));

const { default: LayoutWorkflowActions } = await import("./LayoutWorkflowActions");

const action = (trigger: string, label: string, more: Partial<IWorkflowMenuTrigger> = {}): IWorkflowMenuTrigger =>
    ({ workflow: WORKFLOW_A, trigger, label, weight: 0, ...more });

function listOf(...actions: IWorkflowMenuTrigger[]) {
    state.list = { data: actions, length: actions.length };
}

beforeEach(() => {
    state.record = RECORD;
    state.list = undefined;
    state.paths = [];
    state.starts = [];
    state.triggerState = {};
    state.setEmpty = [];
});
afterEach(() => cleanup());

describe("LayoutWorkflowActions", () => {
    it("asks for the menu triggers of the record's entity", () => {
        listOf(action("offer", "Create offer"));
        render(<LayoutWorkflowActions />);
        expect(state.paths).toContain("/workflows/menu-triggers?bundle=ordermanagement&entity=inquiry");
    });

    it("shows one button per trigger in the order they arrive, with a heading before each group", () => {
        listOf(
            action("order", "Create order"),
            action("offer", "Create offer", { group: "Offer", icon: "picture_as_pdf" }),
            action("mail", "Send offer", { group: "Offer", workflow: WORKFLOW_B }),
            action("archive", "Archive", { group: "Other" }),
        );
        const { container } = render(<LayoutWorkflowActions />);
        expect(screen.getAllByRole("button").map((button) => button.textContent?.replace("idle", "").replace("picture_as_pdf", ""))).toEqual([
            "Create order", "Create offer", "Send offer", "Archive",
        ]);
        // Ungrouped triggers come first without a heading; each group has one heading before its buttons.
        const text = container.textContent ?? "";
        expect(text.indexOf("Create order")).toBeLessThan(text.indexOf("Offer"));
        expect(screen.getAllByText("Offer")).toHaveLength(1);
        expect(text.indexOf("Other")).toBeGreaterThan(text.indexOf("Send offer"));
        expect(text.indexOf("Other")).toBeLessThan(text.indexOf("Archive"));
    });

    it("starts the pressed trigger for the record", () => {
        listOf(action("offer", "Create offer"), action("mail", "Send offer", { workflow: WORKFLOW_B }));
        render(<LayoutWorkflowActions />);
        fireEvent.click(screen.getByRole("button", { name: /Send offer/ }));
        expect(state.starts).toEqual([{ workflow: WORKFLOW_B, trigger: "mail", record: RECORD }]);
    });

    it("locks a button with the hook's state and leaves out a trigger the person may not start", () => {
        listOf(action("offer", "Create offer"), action("mail", "Send offer"), action("order", "Create order"));
        state.triggerState = { mail: { disabled: true, tooltip: "Already executed for this record" }, order: { visible: false } };
        render(<LayoutWorkflowActions />);
        expect(screen.queryByText("Create order")).toBeNull();
        // Found by its text: the kit tooltip names a button it wraps by the tooltip's text.
        const locked = screen.getByText("Send offer").closest("button") as HTMLButtonElement;
        expect(locked.getAttribute("aria-disabled") ?? String(locked.hasAttribute("disabled"))).toBe("true");
        fireEvent.click(locked);
        expect(state.starts).toEqual([]);
    });

    it("shows its title above the list when it has one", () => {
        listOf(action("offer", "Create offer"));
        render(<LayoutWorkflowActions title="Next steps" />);
        expect(screen.getByText("Next steps")).toBeTruthy();
    });

    it("shows nothing without a record, and asks for nothing", () => {
        state.record = "";
        listOf(action("offer", "Create offer"));
        const { container } = render(<LayoutWorkflowActions title="Next steps" />);
        expect(container.textContent).toBe("");
        expect(state.paths.every((path) => path === undefined)).toBe(true);
        expect(state.setEmpty.at(-1)).toBe(true);
    });

    it("shows nothing without triggers and tells its layout that it is empty, and not empty with triggers", () => {
        listOf();
        const empty = render(<LayoutWorkflowActions title="Next steps" />);
        expect(empty.container.textContent).toBe("");
        expect(state.setEmpty.at(-1)).toBe(true);
        empty.unmount();

        listOf(action("offer", "Create offer"));
        render(<LayoutWorkflowActions />);
        expect(state.setEmpty.at(-1)).toBe(false);
    });

    it("does not call itself empty while the list still loads", () => {
        state.list = undefined;
        render(<LayoutWorkflowActions />);
        expect(state.setEmpty).toEqual([]);
    });

    it("shows links instead of buttons with style link, still starting the trigger", () => {
        listOf(action("offer", "Create offer"));
        const { container } = render(<LayoutWorkflowActions style="link" />);
        const link = screen.getByText("Create offer").closest("button, a") as HTMLElement;
        expect(link.getAttribute("data-variant")).toBeNull();
        expect(container.querySelector("[data-variant='outlined']")).toBeNull();
        fireEvent.click(link);
        expect(state.starts).toEqual([{ workflow: WORKFLOW_A, trigger: "offer", record: RECORD }]);
    });

    it("shows only its group, leaves excluded workflows out, and is empty when nothing is left", () => {
        listOf(
            action("order", "Create order"),
            action("offer", "Create offer", { group: "Offer" }),
            action("mail", "Send offer", { group: "Offer", workflow: WORKFLOW_B }),
        );
        const grouped = render(<LayoutWorkflowActions group="Offer" exclude={[WORKFLOW_B]} />);
        expect(screen.getAllByRole("button").map((button) => button.textContent?.replace("idle", ""))).toEqual(["Create offer"]);
        grouped.unmount();

        const none = render(<LayoutWorkflowActions group="Production" />);
        expect(none.container.textContent).toBe("");
        expect(state.setEmpty.at(-1)).toBe(true);
    });
});
