import type { ISystemLogMessage, IValues } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import axios from "axios";

/**
 * @file Spec of the delete confirmation: the sentence naming the record is one translation key with
 * a placeholder (the translation places the name and its quotes), the name is set in bold, and a
 * successful delete reports "Deleted" in the log bar like a save does, never as a notification.
 */

const GERMAN: Record<string, string> = {
    '"%label%" will be deleted.': "„%label%“ wird gelöscht.",
    "Deleted": "Gelöscht",
};
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => GERMAN[text] ?? text,
    useT: () => (text: string) => GERMAN[text] ?? text,
}));
const addMessage = vi.hoisted(() => vi.fn<(message: ISystemLogMessage) => void>());
vi.mock("../../systemLogMessages/SystemLogMessagesContext", () => ({
    useSystemLogMessage: () => ({ addMessage }),
}));
const notified = vi.hoisted(() => vi.fn());
vi.mock("../../notifications/NotificationContext", async () => {
    const { atom } = await import("jotai");
    return { addNotificationAtom: atom(null, (_get, _set, notification: unknown) => { notified(notification); }) };
});

const { DataContextProvider, useDataContextSet } = await import("../../../app/dataContext/DataContext");
const { default: ActionDelete } = await import("./DeleteAction");

const RECORD = { _hid: "Content__shop__orders.6526b7e0f1c2a3b4c5d6e760", title: "Order 7" } as unknown as IValues;

/** Puts the record into the `delete` context, as a delete arm does. */
function Seed() {
    const [, setDelete] = useDataContextSet("delete");
    useEffect(() => { setDelete(RECORD); }, [setDelete]);
    return null;
}

function renderDialog() {
    return render(<QueryClientProvider client={new QueryClient()}>
        <Provider store={createStore()}>
            <DataContextProvider contextName="root">
                <Seed />
                <ActionDelete />
            </DataContextProvider>
        </Provider>
    </QueryClientProvider>);
}

afterEach(() => {
    vi.restoreAllMocks();
    addMessage.mockClear();
    notified.mockClear();
    cleanup();
});

describe("<ActionDelete>", () => {
    it("names the record in one translated sentence, the name in bold", async () => {
        renderDialog();
        const name = await screen.findByText("Order 7");
        expect(name.tagName).toBe("STRONG");
        expect(name.parentElement?.textContent).toBe("„Order 7“ wird gelöscht.");
    });

    it("reports a successful delete in the log bar, not as a notification", async () => {
        const remove = vi.spyOn(axios, "delete").mockResolvedValue({ data: {} });
        renderDialog();
        fireEvent.click(await screen.findByRole("button", { name: "Delete" }));

        await waitFor(() => expect(addMessage).toHaveBeenCalledTimes(1));
        expect(remove).toHaveBeenCalledWith(expect.stringContaining("/content/shop/orders/Content__shop__orders.6526b7e0f1c2a3b4c5d6e760"));
        expect(addMessage).toHaveBeenCalledWith(expect.objectContaining({ title: "Order 7", message: "Gelöscht", variant: "success" }));
        expect(notified).not.toHaveBeenCalled();
    });
});
