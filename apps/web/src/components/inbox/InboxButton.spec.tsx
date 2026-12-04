import type { IWorkflowTaskWire } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the due time of a task in the inbox: it shows in the display zone, never in the zone
 * of the process. So run it also under TZ=Europe/Berlin or TZ=Pacific/Auckland. The moment
 * 2026-03-28T23:30Z is the evening of the 28th in New York and already the 29th in Berlin.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    translateKnown: (text: string) => text,
    useT: () => (text: string) => text,
}));
// The syncs and the dialog talk to the server. Only the panel is under test.
vi.mock("../workflowTasks/TaskInboxSync", () => ({ default: () => null }));
vi.mock("../notifications/NotificationSync", () => ({ default: () => null }));
vi.mock("../workflowTasks/TaskFormDialog", () => ({ default: () => null }));

const { default: InboxButton } = await import("./InboxButton");
const { workflowTasksAtom } = await import("../workflowTasks/TaskInboxContext");
const { displayTimeZoneAtom } = await import("../../utils/displayTimeZone");

const TASK: IWorkflowTaskWire = {
    _hid: "WorkflowTask.65f000000000000000000007",
    title: "Check the order",
    kind: "form",
    formSchema: {},
    assigneeRole: "Role.65f000000000000000000001",
    status: "open",
    jobId: "job-1",
    nodeId: "node-1",
    due: "2026-03-28T23:30:00.000Z",
};

afterEach(() => cleanup());

describe("<InboxButton> due time", () => {
    it("shows the due time of a task in the display zone", () => {
        const store = createStore();
        store.set(displayTimeZoneAtom, "America/New_York");
        store.set(workflowTasksAtom, [TASK]);
        render(<Provider store={store}><InboxButton /></Provider>);

        act(() => { fireEvent.click(screen.getByRole("button", { name: /^Inbox/ })); });

        // The innermost element whose text starts with the due line.
        const dueText = () => screen.getAllByText((_content, element) => /^Due: /.test(element?.textContent ?? "")).at(-1)?.textContent;
        expect(dueText()).toMatch(/\b28\b/);
        expect(dueText()).toMatch(/\b(7|19):30:00\b/);

        // The zone comes from the atom. In Berlin it is already the 29th.
        act(() => { store.set(displayTimeZoneAtom, "Europe/Berlin"); });
        expect(dueText()).toMatch(/\b29\b/);
        expect(dueText()).toMatch(/\b(12|00?):30:00\b/);
    });
});
