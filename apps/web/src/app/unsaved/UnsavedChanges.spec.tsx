// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TabIdProvider, runWillNavigateHooks } from "../tabs/TabContext";
import { UnsavedChangesProvider, useRegisterUnsaved, useUnsavedChanges, type UnsavedEntry } from "./UnsavedChanges";

/**
 * @file Specs of the "Save changes?" question of a tab (designer, 2026-12-04): leaving the tab (closing
 * it, opening another page in it) asks once for all unsaved records, lists them, and answers Cancel
 * (stay), Don't save (leave) or Save (the ticked records, the column's top level first, the page last;
 * leave only when every save worked). A record opened on another one is kept only with it. Closing the
 * record column asks only for the records in the closed levels.
 */

vi.mock("../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
    useT: () => (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
}));

afterEach(cleanup);

type Fake = Omit<UnsavedEntry, "save"> & { ok?: boolean };

const saved: string[] = [];

function FakeForm({ entry }: { entry: Fake }) {
    useRegisterUnsaved({
        ...entry,
        save: async () => {
            saved.push(entry.id);
            return entry.ok ?? true;
        },
    });
    return null;
}

const ORDER: Fake = { id: "order", title: "Order 4711", detail: "2 changes", depth: null };
const CUSTOMER: Fake = { id: "customer", title: "New customer", detail: "Not created yet", depth: 0, dockEntryId: "c" };
const ADDRESS: Fake = { id: "address", title: "New address", detail: "Not created yet", depth: 1, dockEntryId: "a" };

let askColumn: ((ids: string[]) => Promise<string>) | undefined;
function ColumnProbe() {
    const unsaved = useUnsavedChanges();
    askColumn = (ids) => unsaved!.ask((record) => !!record.dockEntryId && ids.includes(record.dockEntryId));
    return null;
}

function renderTab(entries: Fake[]) {
    saved.length = 0;
    return render(
        <TabIdProvider tabId="tab-1">
            <UnsavedChangesProvider>
                {entries.map((entry) => <FakeForm key={entry.id} entry={entry} />)}
                <ColumnProbe />
            </UnsavedChangesProvider>
        </TabIdProvider>,
    );
}

async function leave(): Promise<ReturnType<typeof vi.fn>> {
    const next = vi.fn();
    await act(async () => { runWillNavigateHooks("tab-1", next); });
    return next;
}

/** Presses a button of the question and waits until the saves in a row (a frame apart) are through. */
async function press(name: string | RegExp) {
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
}

describe("leaving a tab", () => {
    it("leaves at once when nothing is unsaved", async () => {
        renderTab([]);
        const next = await leave();
        expect(next).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("asks once, listing every unsaved record, and stays on Cancel", async () => {
        renderTab([ORDER, CUSTOMER]);
        const next = await leave();
        const dialog = screen.getByRole("alertdialog");
        expect(dialog.textContent).toContain("Save changes?");
        expect(dialog.textContent).toContain("Order 4711");
        expect(dialog.textContent).toContain("New customer");
        await press("Cancel");
        expect(next).not.toHaveBeenCalled();
        expect(saved).toEqual([]);
    });

    it("leaves without saving on Don't save", async () => {
        renderTab([ORDER]);
        const next = await leave();
        await press("Don't save");
        expect(next).toHaveBeenCalledTimes(1);
        expect(saved).toEqual([]);
    });

    it("saves the column's top level first and the page last, then leaves", async () => {
        renderTab([ORDER, CUSTOMER, ADDRESS]);
        const next = await leave();
        await press(/^Save/);
        await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
        expect(saved).toEqual(["address", "customer", "order"]);
    });

    it("keeps a record only with the one it was opened on, and saves only the ticked ones", async () => {
        renderTab([ORDER, CUSTOMER, ADDRESS]);
        const next = await leave();
        await act(async () => { fireEvent.click(screen.getByRole("checkbox", { name: "Keep New customer" })); });
        const address = screen.getByRole("checkbox", { name: "Keep New address" });
        expect(address.getAttribute("aria-checked")).toBe("false");
        expect(address.hasAttribute("data-disabled") || address.getAttribute("aria-disabled") === "true").toBe(true);
        await press("Save 1");
        await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
        expect(saved).toEqual(["order"]);
    });

    it("stays when a save fails and saves nothing after it", async () => {
        renderTab([ORDER, { ...CUSTOMER, ok: false }]);
        const next = await leave();
        await press(/^Save/);
        expect(saved).toEqual(["customer"]);
        expect(next).not.toHaveBeenCalled();
    });
});

describe("closing the record column", () => {
    it("asks only for the records in the closed levels", async () => {
        renderTab([ORDER, CUSTOMER, ADDRESS]);
        let answer: Promise<string> | undefined;
        await act(async () => { answer = askColumn!(["a"]); });
        const dialog = screen.getByRole("alertdialog");
        expect(dialog.textContent).toContain("New address");
        expect(dialog.textContent).not.toContain("Order 4711");
        await press("Don't save");
        expect(await answer).toBe("discard");
    });

    it("answers at once when the closed levels hold nothing unsaved", async () => {
        renderTab([ORDER]);
        await expect(askColumn!(["c"])).resolves.toBe("none");
    });
});
