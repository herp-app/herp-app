import type { IForm, IUser } from "herp-types";
import type { QueryClient } from "@tanstack/react-query";
import type { AxiosResponse } from "axios";
import type { MockInstance } from "vitest";
import type { FormActionSubmit } from "../../components/forms/FormAction";
import type { FakeSocketListener } from "../../../test/util/contentPathServer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";
import { MemoryRouter } from "react-router-dom";
import axios from "axios";
import { BUNDLE_LIST, INQUIRY_ENTITY, INQUIRY_PATH, ORDERMANAGEMENT_HID, inquiryHid, servePaths } from "../../../test/util/contentPathServer";

/**
 * @file Tests that a save of the own profile loads /users/info again and puts the user into the
 * user atom. So a new time zone or a new language works without a page reload. A failed save and
 * the save of another form do not load the user info.
 */

const socket = vi.hoisted(() => new Set<FakeSocketListener>());

vi.mock("../../utils/socket/useSocketListener", async () => {
    const { fakeSocketModule } = await import("../../../test/util/contentPathServer");
    return fakeSocketModule(socket);
});
vi.mock("../../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// The header shows the breadcrumb of the menus, which this test does not need.
vi.mock("../../ui/section/SectionHeader", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("../../app/tabs/useTabNavigate", () => ({
    default: () => ({ backOne: () => undefined, promoteToEdit: () => undefined }),
}));
// The form is a button that submits a new zone and language. A refused save rejects, the button
// swallows that like the real form does.
vi.mock("../../components/forms/Form", () => ({
    default: ({ onSubmit }: { onSubmit?: FormActionSubmit }) => (
        <button onClick={() => {
            void Promise.resolve(onSubmit?.({ _hid: "", timezone: "Asia/Tokyo", language: "de" }, () => undefined)).catch(() => undefined);
        }}>submit</button>
    ),
}));

const { DataContextProvider } = await import("../../app/dataContext/DataContext");
const { SystemLogMessagesProvider } = await import("../../components/systemLogMessages/SystemLogMessagesContext");
const { userAtom } = await import("../../components/user/UserContext");
const { default: ProfileSection } = await import("./ProfileSection");
const { default: FormSection } = await import("./FormSection");

const PROFILE_FORM_HID = "Form.6acdd5204fe4aa0578ddd6aa";
const SYSTEM_BUNDLE_HID = "Bundle.60225c7f7b6d3248e45a5f00";
const USER_HID = "Content__system__users.6b04bb4b06a435c5c622cc9b";
const USER_PATH = `/content/system/users/${USER_HID}`;

const USERS_ENTITY = { _hid: "Entity.60225caf44a0b4492923d4f3", type: "entity", bundle: SYSTEM_BUNDLE_HID, name: "users", label: "User", fields: {} };
const PROFILE_FORM: IForm = {
    _hid: PROFILE_FORM_HID, type: "form", bundle: SYSTEM_BUNDLE_HID, name: "userProfileForm", label: "Profile",
    entity: USERS_ENTITY, layouts: [],
} as unknown as IForm;

const OTHER_FORM_HID = "Form.6179165c20b32aa362bfba91";
const OTHER_MENU_FORM = { _hid: OTHER_FORM_HID, type: "form" as const, bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry", entity: String(INQUIRY_ENTITY._hid) };
const OTHER_FORM: IForm = {
    _hid: OTHER_FORM_HID, type: "form", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
    entity: INQUIRY_ENTITY, layouts: [],
} as unknown as IForm;
const OTHER_RECORD = inquiryHid(6);

const SIGNED_IN: IUser = { _hid: USER_HID, username: "gina", realName: "Gina", email: "gina@example.com", language: "en", password: "", roles: [] };
const SAVED: IUser = { ...SIGNED_IN, language: "de", timezone: "Asia/Tokyo" };

const BUNDLES = {
    data: [...BUNDLE_LIST.data, { _hid: SYSTEM_BUNDLE_HID, type: "bundle", name: "system", label: "System" }],
    length: BUNDLE_LIST.length + 1,
};

function ok<T>(data: T): AxiosResponse<T> {
    return { data, status: 200, statusText: "OK", headers: {}, config: { headers: axios.defaults.headers.common } } as AxiosResponse<T>;
}

/** Serves the two forms, their records and /bundles. */
function serve() {
    return servePaths((path) => {
        if (path === `/forms/${PROFILE_FORM_HID}`) return PROFILE_FORM;
        if (path === `/forms/${OTHER_FORM_HID}`) return OTHER_FORM;
        if (path === "/bundles") return BUNDLES;
        if (path === USER_PATH) return { _hid: USER_HID, realName: "Gina", language: "en" };
        if (path === `${INQUIRY_PATH}/${OTHER_RECORD}`) return { _hid: OTHER_RECORD, title: "Old" };
        return undefined;
    });
}

type Store = ReturnType<typeof createStore>;

/** Renders the page inside a tab scope with a signed-in user. */
function renderPage(client: QueryClient, store: Store, page: React.ReactNode, contentId?: string) {
    const initialData = contentId ? {
        action: { values: { _hid: "", edit: {} }, schema: {} },
        contentId: { values: { _hid: "", contentId }, schema: {} },
    } : undefined;
    return render(
        <QueryClientProvider client={client}>
            <Provider store={store}>
                <MemoryRouter>
                    <SystemLogMessagesProvider>
                        <DataContextProvider contextName="root">
                            <DataContextProvider contextName="tab" initialData={initialData}>
                                {page}
                            </DataContextProvider>
                        </DataContextProvider>
                    </SystemLogMessagesProvider>
                </MemoryRouter>
            </Provider>
        </QueryClientProvider>,
    );
}

function signedInStore(): Store {
    const store = createStore();
    store.set(userAtom, SIGNED_IN);
    return store;
}

/** The urls below the backend of the GETs to /users/info. */
const userInfoCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): string[] =>
    calls.map(([url]) => String(url)).filter((url) => url.endsWith("/users/info"));

/** The urls of the calls that wrote content. The translations report missing keys with a post, too. */
const contentCalls = (calls: ReadonlyArray<ReadonlyArray<unknown>>): string[] =>
    calls.map(([url]) => String(url)).filter((url) => url.includes("/content/"));

const settle = (ms = 100) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

let get: MockInstance<typeof axios.get>;

beforeEach(() => {
    socket.clear();
    get = vi.spyOn(axios, "get").mockImplementation(async (url: string) => {
        if (url.endsWith("/users/info")) return ok({ user: SAVED, adminMode: false });
        return ok({ data: [], length: 0 });
    });
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("ProfileSection", () => {
    it("loads /users/info once after a save and puts the saved zone and language into the user atom", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue(ok({ _hid: USER_HID }));
        const store = signedInStore();
        const { client } = serve();
        renderPage(client, store, <ProfileSection />);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(contentCalls(put.mock.calls)).toEqual([`/api${USER_PATH}`]));
        await waitFor(() => expect(store.get(userAtom).timezone).toBe("Asia/Tokyo"));
        expect(store.get(userAtom).language).toBe("de");
        await settle();
        expect(userInfoCalls(get.mock.calls)).toHaveLength(1);
    });

    it("does not load /users/info when the save fails", async () => {
        const put = vi.spyOn(axios, "put").mockRejectedValue(new Error("refused"));
        const store = signedInStore();
        const { client } = serve();
        renderPage(client, store, <ProfileSection />);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(contentCalls(put.mock.calls)).toHaveLength(1));
        await settle();
        expect(userInfoCalls(get.mock.calls)).toEqual([]);
        expect(store.get(userAtom)).toEqual(SIGNED_IN);
    });

    it("keeps the user when /users/info fails after the save", async () => {
        vi.spyOn(axios, "put").mockResolvedValue(ok({ _hid: USER_HID }));
        get.mockImplementation(async (url: string) => {
            if (url.endsWith("/users/info")) throw new Error("offline");
            return ok({ data: [], length: 0 });
        });
        const store = signedInStore();
        const { client } = serve();
        renderPage(client, store, <ProfileSection />);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(userInfoCalls(get.mock.calls)).toHaveLength(1));
        await settle();
        expect(store.get(userAtom)).toEqual(SIGNED_IN);
    });
});

describe("FormSection of another form", () => {
    it("does not load /users/info after a save", async () => {
        const put = vi.spyOn(axios, "put").mockResolvedValue(ok({ _hid: OTHER_RECORD }));
        const store = signedInStore();
        const { client } = serve();
        renderPage(client, store, <FormSection form={OTHER_MENU_FORM} />, OTHER_RECORD);

        fireEvent.click(await screen.findByText("submit"));
        await waitFor(() => expect(contentCalls(put.mock.calls)).toEqual([`/api${INQUIRY_PATH}/${OTHER_RECORD}`]));
        await settle();
        expect(userInfoCalls(get.mock.calls)).toEqual([]);
        expect(store.get(userAtom)).toEqual(SIGNED_IN);
    });
});
