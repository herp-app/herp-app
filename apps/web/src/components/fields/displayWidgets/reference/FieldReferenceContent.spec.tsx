import type { IFieldReference, IFieldsDisplayDefaultConfiguration, IFieldWidget, ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider, atom, createStore } from "jotai";

/**
 * @file Unit test of the record the fields of a referenced document read. The widget lays the
 * referenced record out inside the page of another record. A field widget in it reads the referenced
 * record as `contentValues`, like in a form, and not the record of the page around it.
 */

const HOST = { _hid: "Content__masterdata__productVariant.6b1bb0000000000000000001", subject: "page record" };
const REFERENCED = { _hid: "Content__hisGeneral__contractPrice.6b1bb0000000000000000002", subject: "referenced record" };

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
// Local-only providers: the server sync is not under test.
vi.mock("../../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../../displays/DisplayContext", () => ({
    DisplayProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    displayStateAtom: atom({ layouts: undefined }),
}));
// The entity, the display and the referenced record come without requests.
vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string) => ({ data: path?.startsWith("/entities/") ? { fields: {} } : path?.startsWith("/displays/") ? { layouts: [] } : undefined, error: undefined }),
}));
vi.mock("../../../../utils/useContentById", () => ({
    default: () => ({ data: REFERENCED, error: undefined }),
    isNotFoundError: () => false,
}));
// The fields layer is replaced by a probe that shows what a field widget would read.
vi.mock("../../../displays/DisplayFieldsLayer", async () => {
    const { useDataContextById } = await import("../../../../app/dataContext/DataContext");
    return {
        default: function Probe() {
            const contentValues = useDataContextById<IValues>("contentValues");
            return <div data-testid="inside">{String(contentValues?.subject ?? "-")}</div>;
        },
    };
});

const { default: FieldReferenceContent } = await import("./FieldReferenceContent");
const { DataContextProvider, useDataContextSet } = await import("../../../../app/dataContext/DataContext");

const SCHEMA = {} as ISchema;
const field = {
    _hid: "Field__reference.6b1bb0000000000000000003",
    type: "field",
    fieldType: "reference",
    name: "contractPrice",
    label: "Contract price",
    reference: { type: "Content__hisGeneral__contractPrice" },
} as unknown as IFieldReference;
const widget = { configuration: { display: "Display.6b1bb0000000000000000004" } } as unknown as IFieldWidget<IValues>;
const display = {} as IFieldsDisplayDefaultConfiguration;

/** The page around the widget: it publishes its own record, like a display or a form does. */
function Page() {
    const [setContext] = useDataContextSet("contentValues");
    useEffect(() => {
        setContext(HOST, SCHEMA);
    }, [setContext]);
    return <FieldReferenceContent value={REFERENCED._hid} field={field} widget={widget} display={display} />;
}

describe("FieldReferenceContent", () => {
    it("lets the fields of the referenced document read the referenced record, not the record of the page", async () => {
        render(
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <Page />
                </DataContextProvider>
            </Provider>,
        );
        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(screen.getByTestId("inside").textContent).toBe("referenced record");
    });
});
