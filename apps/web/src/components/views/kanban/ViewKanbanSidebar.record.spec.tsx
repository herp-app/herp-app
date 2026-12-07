import type { IEntity, IForm, IValues, IView } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { FormActionChange, FormActionRef, FormActionSubmit } from "../../forms/FormAction";
import type { FormStateActions } from "../../forms/formContext/FormContext";
import type { FakeSocketListener } from "../../../../test/util/contentPathServer";
import type { Ref } from "react";
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import axios from "axios";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, deferred, inquiryHid, servePaths,
} from "../../../../test/util/contentPathServer";

/**
 * @file Tests what the rail of a chosen kanban card does with its record. The form saves the record
 * 1.2 seconds after the last change. It sends only the fields the person changed, without the _hid,
 * as a PUT to the record's path. So a column the card moved to meanwhile is not written back. The save status above the form says "Edited" after a change and "Saving changes" during the save.
 * A value the api refuses gets its error on its field. The card's menu gets the loaded record. A card
 * that closes while a change still waits for its save does not fail.
 */

/** What the test reads from the form. It keeps the handlers of the last render and a spy for a save. */
type FormProbe = {
    onChange?: FormActionChange;
    onSubmit?: FormActionSubmit;
    saved: Mock<() => void>;
};

const socket = vi.hoisted(() => new Set<FakeSocketListener>());
const form = vi.hoisted((): FormProbe => ({ saved: vi.fn<() => void>() }));
// useT gives the same function on every render, as the real one does. A new function on each
// render would run every memo again and hide a missing dependency.
const translate = vi.hoisted(() => (text: string): string => text);

vi.mock("../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: translate,
    useT: () => translate,
}));
// The form keeps its handlers for the test and shows the header and the action its page host offers.
vi.mock("../../forms/Form", async () => {
    const { useImperativeHandle } = await import("react");
    const { usePageAreaTargets } = await import("../../../ui/section/PageAreaTargetContext");
    return {
        default: (props: { onChange?: FormActionChange; onSubmit?: FormActionSubmit; actionRef?: Ref<FormActionRef> }) => {
            form.onChange = props.onChange;
            form.onSubmit = props.onSubmit;
            useImperativeHandle(props.actionRef, () => ({
                saved: () => { form.saved(); },
                validate: () => undefined,
                validateSync: () => [],
                hasUserEdits: () => false,
            }));
            const targets = usePageAreaTargets();
            return <div data-testid="form">
                <div data-testid="header">{targets?.railPage?.header}</div>
                <div data-testid="action">{targets?.railPage?.action}</div>
            </div>;
        },
    };
});
// The card's menu shows which record it acts on.
vi.mock("./ViewKanbanItemActions", () => ({
    default: ({ item }: { item: IValues }) => <span data-testid="menu" data-hid={item._hid} data-title={String(item.title)} />,
}));

const { DataContextProvider } = await import("../../../app/dataContext/DataContext");
const { viewConfigAtom } = await import("../ViewContext");
const { default: ViewKanbanSidebar } = await import("./ViewKanbanSidebar");

const FORM: IForm = {
    _hid: "Form.6179165c20b32aa362bfbad1", type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const VIEW: IView = {
    _hid: "View.6179165c20b32aa362bfbad2", type: "view", bundle: ORDERMANAGEMENT_HID, name: "board", label: "Board",
    entity: INQUIRY_ENTITY,
    viewType: { kanban: { _hid: "", itemActions: [{ _hid: "Menu.6179165c20b32aa362bfbad3", label: "Show", action: { display: { _hid: "Display.6179165c20b32aa362bfbad4" } } }] } },
} as unknown as IView;
const RECORD = inquiryHid(9);
const RECORD_PATH = `/api${INQUIRY_PATH}/${RECORD}`;

function serve() {
    return servePaths((path) => {
        if (path === "/bundles") return BUNDLE_LIST;
        if (path === `${INQUIRY_PATH}/${RECORD}`) return { _hid: RECORD, title: "Old", status: "open" };
        return undefined;
    });
}

function renderSidebar(client: QueryClient) {
    const store = createStore();
    store.set(viewConfigAtom, VIEW);
    return render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <ViewKanbanSidebar form={FORM} entity={INQUIRY_ENTITY as IEntity} contentId={RECORD} railTarget={null} />
                </DataContextProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

/** Renders the sidebar and waits for its form. */
async function openCard(): Promise<ReturnType<typeof renderSidebar>> {
    const result = renderSidebar(serve().client);
    await screen.findByTestId("form");
    return result;
}

/** The calls that wrote content. The translations report missing keys with a post, too. */
const contentCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): ReadonlyArray<ReadonlyArray<unknown>> =>
    calls.filter(([url]) => String(url).includes("/content/"));

/** Saves `values` as the form does and waits for the answer. Gives the error of a failed save. */
async function submit(values: IValues, dispatch: (action: FormStateActions) => void = () => undefined): Promise<unknown> {
    let failure: unknown = undefined;
    await act(async () => {
        await form.onSubmit?.(values, dispatch).catch((error: unknown) => { failure = error ?? "failed"; });
    });
    return failure;
}

const header = (): string => screen.getByTestId("header").textContent ?? "";

beforeEach(() => {
    socket.clear();
    form.saved = vi.fn<() => void>();
    form.onChange = undefined;
    form.onSubmit = undefined;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("ViewKanbanSidebar with its record", () => {
    it("shows no save status for a card just opened, Edited after a change, Saving changes until the save is over", async () => {
        const answer = deferred<{ data: IValues }>();
        vi.spyOn(axios, "put").mockReturnValue(answer.promise);
        await openCard();
        expect(header()).toBe("");

        act(() => { form.onChange?.({ _hid: RECORD, title: "New" }); });
        expect(header()).toContain("Edited");

        let saving: Promise<void> | undefined;
        act(() => { saving = form.onSubmit?.({ _hid: RECORD, title: "New" }, () => undefined); });
        expect(header()).toContain("Saving changes");

        await act(async () => {
            answer.resolve({ data: { _hid: RECORD, title: "New" } });
            await saving;
        });
        // The save is over. AutoSaveStatus shows "Saved changes" only for one render today.
        expect(header()).not.toContain("Saving changes");
        expect(header()).not.toContain("Edited");
    });

    it("saves 1.2 seconds after the last change, once for changes in a row", async () => {
        await openCard();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        act(() => { form.onChange?.({ _hid: RECORD, title: "N" }); });
        act(() => { vi.advanceTimersByTime(1199); });
        expect(form.saved).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(1); });
        expect(form.saved).toHaveBeenCalledTimes(1);

        // A change before the moment is over moves the save to 1.2 seconds after that change.
        act(() => { form.onChange?.({ _hid: RECORD, title: "Ne" }); });
        act(() => { vi.advanceTimersByTime(600); });
        act(() => { form.onChange?.({ _hid: RECORD, title: "New" }); });
        act(() => { vi.advanceTimersByTime(1100); });
        expect(form.saved).toHaveBeenCalledTimes(1);
        act(() => { vi.advanceTimersByTime(100); });
        expect(form.saved).toHaveBeenCalledTimes(2);
    });

    it("does not fail when the card closes while a change still waits for its save", async () => {
        const { unmount } = await openCard();
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        act(() => { form.onChange?.({ _hid: RECORD, title: "New" }); });
        unmount();
        // The form is gone now. A save that still runs would find no form to call.
        expect(() => { vi.advanceTimersByTime(1200); }).not.toThrow();
    });

    it("sends the values without their _hid as a PUT to the record's path", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD } });
        await openCard();

        expect(await submit({ _hid: RECORD, title: "New" })).toBeUndefined();
        expect(contentCalls(put.mock.calls)).toEqual([[RECORD_PATH, { title: "New" }]]);
    });

    it("does not write back the old column after the card was dragged to another one while its rail is open", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD } });
        const { client } = serve();
        renderSidebar(client);
        await screen.findByTestId("form");
        act(() => { client.setQueryData([`${INQUIRY_PATH}/${RECORD}`], { _hid: RECORD, title: "Old", status: "done" }); });

        // the form still has the column it started with
        expect(await submit({ _hid: RECORD, title: "New", status: "open" })).toBeUndefined();
        expect(contentCalls(put.mock.calls)).toEqual([[RECORD_PATH, { title: "New" }]]);
    });

    it("puts the error of a value the api refuses on its field, and the save fails", async () => {
        vi.spyOn(axios, "put").mockRejectedValue({
            response: { status: 400, data: { name: "ValidationError", type: "min", path: ["title"], message: "title must be longer", schemaName: "inquiry", errorText: "Too short" } },
        });
        const dispatch = vi.fn();
        await openCard();

        expect(await submit({ _hid: RECORD, title: "N" }, dispatch)).toBeDefined();
        expect(dispatch.mock.calls).toEqual([
            [{ type: "SHOW_ERROR", fieldPath: ["title"] }],
            [{ type: "SET_ERROR", fieldPath: ["title"], error: "Too short" }],
        ]);
    });

    it("puts no error on a field when the save fails for another reason, and the save fails", async () => {
        vi.spyOn(axios, "put").mockRejectedValue({ response: { status: 500, data: { message: "Down" } } });
        const dispatch = vi.fn();
        await openCard();

        expect(await submit({ _hid: RECORD, title: "New" }, dispatch)).toBeDefined();
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("gives the card's menu the loaded record", async () => {
        await openCard();
        const menu = screen.getByTestId("menu");
        expect(menu.getAttribute("data-hid")).toBe(RECORD);
        expect(menu.getAttribute("data-title")).toBe("Old");
    });
});
