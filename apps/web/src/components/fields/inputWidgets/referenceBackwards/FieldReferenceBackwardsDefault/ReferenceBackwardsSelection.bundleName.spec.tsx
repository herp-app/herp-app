import type { IFieldReferenceBackwards, IForm, IView } from "herp-types";
import type { FormActionSubmit } from "../../../../forms/FormAction";
import type { FakeSocketListener } from "../../../../../../test/util/contentPathServer";
import type { ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import axios from "axios";
import {
    BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID,
    contentRequests, deferred, inquiryHid, servePaths,
} from "../../../../../../test/util/contentPathServer";

/**
 * @file Tests that the modal of a backwards reference addresses the records of its view and form
 * by the bundle NAME. The view and form configs carry the bundle as a hid. The select tab loads
 * the list of a configured view under the name and waits for /bundles first. A view generated
 * from the reference type carries the name already and does not wait. The create and edit tabs
 * post and put to the name path.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../../../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../../../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// Which view type renders the rows does not matter here.
vi.mock("../../../../views/View", () => ({ default: () => <div data-testid="view" /> }));
// The form is a button that submits fixed values.
vi.mock("../../../../forms/Form", () => ({
    default: ({ onSubmit }: { onSubmit?: FormActionSubmit }) => (
        <button onClick={() => { void onSubmit?.({ _hid: "", title: "New" }, () => undefined); }}>submit</button>
    ),
}));

const { DataContextProvider } = await import("../../../../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../../../systemLogMessages/SystemLogMessagesContext");
const { default: ReferenceBackwardsSelectionView } = await import("./ReferenceBackwardsSelectionView");
const { default: ReferenceSelectionForm } = await import("./ReferenceSelectionForm");

const VIEW_HID = "View.6179165c20b32aa362bfba81";
const FORM_HID = "Form.6179165c20b32aa362bfba82";
const VIEW: IView = {
    _hid: VIEW_HID, type: "view", bundle: ORDERMANAGEMENT_HID, name: "inquiries", label: "Inquiries",
    entity: INQUIRY_ENTITY,
    viewType: { table: { _hid: "", columns: [] } },
} as unknown as IView;
const FORM: IForm = {
    _hid: FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const FIELD = { name: "inquiries", fieldType: "referenceBackwards", reference: { type: "Content__ordermanagement__inquiry", field: "customer" } } as unknown as IFieldReferenceBackwards;
const RECORD = inquiryHid(4);

/** Serves the view, the form, the entity, the record and /bundles. `bundles` answers /bundles. */
function serve(bundles: () => unknown = () => BUNDLE_LIST) {
    return servePaths((path) => {
        if (path === `/views/${VIEW_HID}`) return VIEW;
        if (path === `/forms/${FORM_HID}`) return FORM;
        if (path === "/entities/ordermanagement/inquiry") return INQUIRY_ENTITY;
        if (path === "/bundles") return bundles();
        if (path === `${INQUIRY_PATH}/${RECORD}`) return { _hid: RECORD, title: "Old" };
        if (path.startsWith("/content/")) return { data: [], length: 0 };
        return undefined;
    });
}

function renderIn(client: QueryClient, node: ReactNode) {
    return render(
        <QueryClientProvider client={client}>
            <Provider store={createStore()}>
                <SystemLogMessagesProvider>
                    <DataContextProvider contextName="root">{node}</DataContextProvider>
                </SystemLogMessagesProvider>
            </Provider>
        </QueryClientProvider>,
    );
}

/** The urls of the calls that wrote content. The translations report missing keys with a post, too. */
const contentCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): string[] =>
    calls.map(([url]) => String(url)).filter((url) => url.includes("/content/"));

const settle = (ms = 50) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
    socket.clear();
    localStorage.clear();
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("ReferenceBackwardsSelectionView", () => {
    it("loads the list of the configured view under the bundle name", async () => {
        const { client, requests } = serve();
        renderIn(client, <ReferenceBackwardsSelectionView viewId={VIEW_HID} referenceBackwardsField={FIELD} onSelectionChange={() => undefined} />);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
    });

    it("loads nothing under the bundle hid while /bundles is still loading", async () => {
        const bundles = deferred<unknown>();
        const { client, requests } = serve(() => bundles.promise);
        renderIn(client, <ReferenceBackwardsSelectionView viewId={VIEW_HID} referenceBackwardsField={FIELD} onSelectionChange={() => undefined} />);
        await waitFor(() => expect(requests).toContain("/bundles"));
        await settle(100);
        expect(contentRequests(requests)).toEqual([]);

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
    });

    it("loads a generated view under the bundle name of the reference type without waiting", async () => {
        const bundles = deferred<unknown>();
        const { client, requests } = serve(() => bundles.promise);
        renderIn(client, <ReferenceBackwardsSelectionView referenceBackwardsField={FIELD} onSelectionChange={() => undefined} />);
        await waitFor(() => expect(contentRequests(requests)).toHaveLength(1));
        expect(contentRequests(requests)[0].split("&")[0]).toBe(INQUIRY_PATH);
        await act(async () => { bundles.resolve(BUNDLE_LIST); });
    });
});

describe("ReferenceSelectionForm of a backwards reference", () => {
    it("creates a record under the bundle name", async () => {
        const post = vi.spyOn(axios, "post").mockResolvedValue({ data: { _hid: inquiryHid(9) } });
        const onChange = vi.fn();
        const { client } = serve();
        renderIn(client, <ReferenceSelectionForm formId={FORM_HID} onChange={onChange} />);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(onChange).toHaveBeenCalledWith(inquiryHid(9)));
        expect(contentCalls(post.mock.calls)).toEqual([`/api${INQUIRY_PATH}`]);
    });

    it("updates a record under the bundle name", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD } });
        const onChange = vi.fn();
        const { client } = serve();
        renderIn(client, <ReferenceSelectionForm formId={FORM_HID} contentId={RECORD} onChange={onChange} />);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(onChange).toHaveBeenCalledWith(RECORD));
        expect(contentCalls(put.mock.calls)).toEqual([`/api${INQUIRY_PATH}/${RECORD}`]);
    });

    it("shows no form while /bundles is still loading", async () => {
        const bundles = deferred<unknown>();
        const { client, requests } = serve(() => bundles.promise);
        renderIn(client, <ReferenceSelectionForm formId={FORM_HID} onChange={() => undefined} />);
        await waitFor(() => expect(requests).toContain(`/forms/${FORM_HID}`));
        await settle(100);
        expect(screen.queryByText("submit")).toBeNull();

        await act(async () => { bundles.resolve(BUNDLE_LIST); });
        expect(await screen.findByText("submit")).toBeTruthy();
    });
});
