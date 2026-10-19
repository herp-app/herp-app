import type { ISchema, IValues } from "herp-types";
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Unit test of RecordContextPublisher: a child sees `contentId` and `contentValues` of the
 * record, nothing leaks into the parent scope.
 */

// Local-only providers: the server sync is not under test.
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));

const { DataContextProvider, useDataContextById } = await import("../../app/dataContext/DataContext");
const { default: RecordContextPublisher } = await import("./RecordContextPublisher");

const HID = "Content__shop__order.65f000000000000000000009";
const SCHEMA = {
    number: { _hid: "Field.65f00000000000000000000a", type: "field", fieldType: "string", name: "number", label: "Number" },
} as unknown as ISchema;
const VALUES: IValues = { _hid: HID, number: "A-17" };

/** What a view base filter `{{context(contentId:/contentId)}}` or a timeline reads. */
function Probe({ id }: { id: string }) {
    const contentId = useDataContextById<{ _hid: string; contentId?: string }>("contentId");
    const contentValues = useDataContextById<IValues>("contentValues");
    return <div data-testid={id}>{`${contentId?.contentId ?? "-"}|${String(contentValues?.number ?? "-")}`}</div>;
}

function Tree({ showRecord }: { showRecord: boolean }) {
    return (
        <DataContextProvider contextName="root">
            <Probe id="outside" />
            {showRecord && (
                <DataContextProvider contextName={`mobile-display-${HID}`} parent>
                    <RecordContextPublisher hid={HID} values={VALUES} schema={SCHEMA} />
                    <Probe id="inside" />
                </DataContextProvider>
            )}
        </DataContextProvider>
    );
}

describe("RecordContextPublisher", () => {
    it("publishes the record as contentId and contentValues into its own scope only", () => {
        const store = createStore();
        const view = render(<Provider store={store}><Tree showRecord /></Provider>);

        expect(screen.getByTestId("inside").textContent).toBe(`${HID}|A-17`);
        // The record does not leak into the parent scope (other tabs, the root).
        expect(screen.getByTestId("outside").textContent).toBe("-|-");

        view.rerender(<Provider store={store}><Tree showRecord={false} /></Provider>);
        expect(screen.queryByTestId("inside")).toBeNull();
        expect(screen.getByTestId("outside").textContent).toBe("-|-");
    });
});
