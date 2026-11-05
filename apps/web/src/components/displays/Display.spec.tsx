import type { ISchema, IValues } from "herp-types";
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Unit test of Display's `contentValues`: what a field inside the display reads from its
 * data context. It follows the record while the display stays mounted (a live update of a
 * timeline entry) and is cleared from the display's own scope when it unmounts.
 */

// Local-only providers: the server sync is not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("./DisplayContext", () => ({
    DisplayProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
// The fields layer is replaced by a probe that shows what a field widget would read.
vi.mock("./DisplayFieldsLayer", async () => {
    const { useDataContextById } = await import("../../app/dataContext/DataContext");
    return {
        default: function Probe() {
            const contentValues = useDataContextById<IValues>("contentValues");
            return <div data-testid="inside">{String(contentValues?.subject ?? "-")}</div>;
        },
    };
});

const { default: Display } = await import("./Display");
const { DataContextProvider, useDataContextById } = await import("../../app/dataContext/DataContext");

const SCHEMA = {} as ISchema;
const HID = "Content__email__mail.65f000000000000000000009";

function Outside() {
    const contentValues = useDataContextById<IValues>("contentValues");
    return <div data-testid="outside">{String(contentValues?.subject ?? "-")}</div>;
}

function Tree({ values }: { values?: IValues }) {
    return (
        <DataContextProvider contextName="root">
            <Outside />
            {values && <Display schema={SCHEMA} values={values} />}
        </DataContextProvider>
    );
}

/** Lets the deferred clear (a microtask) run. */
async function settle() {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });
}

describe("Display", () => {
    it("keeps contentValues in step with its values while it stays mounted", async () => {
        const store = createStore();
        const view = render(<Provider store={store}><Tree values={{ _hid: HID, subject: "first" }} /></Provider>);
        await settle();
        expect(screen.getByTestId("inside").textContent).toBe("first");

        view.rerender(<Provider store={store}><Tree values={{ _hid: HID, subject: "second" }} /></Provider>);
        await settle();
        expect(screen.getByTestId("inside").textContent).toBe("second");
    });

    it("publishes into its own scope only, and nothing is left after it unmounts", async () => {
        const store = createStore();
        const view = render(<Provider store={store}><Tree values={{ _hid: HID, subject: "first" }} /></Provider>);
        await settle();
        expect(screen.getByTestId("outside").textContent).toBe("-");

        view.rerender(<Provider store={store}><Tree /></Provider>);
        await settle();
        expect(screen.queryByTestId("inside")).toBeNull();
        expect(screen.getByTestId("outside").textContent).toBe("-");
    });
});
