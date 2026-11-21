import type { IApp, IAppSettingsUpdate, IAppSettingsView, IField } from "herp-types";
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import SystemLogMessagesInterceptor from "../../../../components/systemLogMessages/SystemLogMessagesInterceptor";
import { SystemLogMessagesProvider, useSystemLogMessagesState } from "../../../../components/systemLogMessages/SystemLogMessagesContext";
import AppManageSettings from "./AppManageSettings";

/**
 * @file Spec of the settings card of an app's page with the real <Form>: the server's schema and
 * values reach the form, a save sends `{ values }` as the form submits them (its bookkeeping `_hid`
 * at the top only, none in a document of a list), a refusal and a misfit each show one line, and
 * the card stays away for a viewer who is no administrator, whose 403 stays out of the system-log
 * bar. A secret setting renders with the secret widget: it shows only the status the server read,
 * a save of the form as read sends that status back (which keeps the value), and a typed value goes
 * out as a set operation.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const APP_ID = "App.6ad000000000000000000001";
const APP: IApp = { _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0", installed: true };

function setting(label: string, hex: string, definition: Partial<IField>): IField {
    return { _hid: `Field.${hex}`, type: "field", bundle: BUNDLE, name: label, label, fieldType: "string", ...definition } as IField;
}

const VIEW: IAppSettingsView = {
    schema: {
        url: setting("Url", "6ad000000000000000000011", {}),
        endpoints: setting("Endpoints", "6ad000000000000000000012", {
            fieldType: "multiple",
            optional: true,
            items: setting("Endpoint", "6ad000000000000000000013", {
                fieldType: "document",
                fields: { path: setting("Path", "6ad000000000000000000014", {}) },
            }),
        }),
    },
    values: { url: "http://gotenberg:3000", endpoints: [{ path: "/convert" }] },
};

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });

const originalAdapter = Axios.defaults.adapter;
const puts: Array<{ url: string; body: IAppSettingsUpdate }> = [];
let loaded: IAppSettingsView;
let refusal: unknown;

beforeEach(() => {
    puts.length = 0;
    loaded = VIEW;
    refusal = undefined;
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) =>
        respond(url.endsWith(`/apps/${APP_ID}/settings`) ? loaded : {})) as unknown as typeof Axios.get);
    // The server keeps what it was sent and answers with the view of it.
    vi.spyOn(Axios, "put").mockImplementation((async (url: string, body: IAppSettingsUpdate) => {
        puts.push({ url, body });
        if (refusal) {
            throw new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond(refusal, 400));
        }
        return respond({ ...loaded, values: body.values });
    }) as unknown as typeof Axios.put);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
    Axios.defaults.adapter = originalAdapter;
});

/** The card on the app's query cache, whose default query function names the quiet statuses. */
const renderCard = () => render(<QueryClientProvider client={queryClient}><AppManageSettings app={APP} /></QueryClientProvider>);

/** The input of the field at `path` — by path, since the items of a list share their field hids. */
const input = (path: string): HTMLInputElement | null => document.querySelector(`[data-field-path="${path}"] input`);

describe("AppManageSettings", () => {
    it("renders the server's schema with its values", async () => {
        renderCard();

        expect(await screen.findByText("Settings")).toBeTruthy();
        await waitFor(() => expect(input("url")?.value).toBe("http://gotenberg:3000"));
        expect(input("endpoints.0.path")?.value).toBe("/convert");
    });

    it("saves { values } with no _hid inside a list of documents, and shows the answer", async () => {
        renderCard();
        await waitFor(() => expect(input("endpoints.0.path")?.value).toBe("/convert"));

        fireEvent.click(screen.getByRole("button", { name: "Add a $item$" }));
        await waitFor(() => expect(input("endpoints.1.path")).toBeTruthy());
        fireEvent.change(input("endpoints.1.path") as HTMLInputElement, { target: { value: "/merge" } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0].url).toMatch(new RegExp(`/apps/${APP_ID}/settings$`));
        expect(puts[0].body).toEqual({ values: { _hid: "", url: "http://gotenberg:3000", endpoints: [{ path: "/convert" }, { path: "/merge" }] } });
        expect(await screen.findByText("Saved.")).toBeTruthy();
        await waitFor(() => expect(input("endpoints.1.path")?.value).toBe("/merge"));
    });

    it("shows the reason of a refused save", async () => {
        refusal = { message: "Invalid", category: "validation", errorText: "This field is not valid", path: ["endpoints", "0", "path"] };
        renderCard();
        await waitFor(() => expect(input("url")?.value).toBe("http://gotenberg:3000"));

        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        expect(await screen.findByText("This field is not valid [endpoints.0.path]")).toBeTruthy();
        expect(screen.queryByText("Saved.")).toBeNull();
    });

    it("shows stored values that do not fit as stored, with the reason", async () => {
        loaded = { ...VIEW, values: { url: "http://old:3000", endpoints: "/convert" }, error: "endpoints: must be an array" };
        renderCard();

        expect(await screen.findByText(/endpoints: must be an array/)).toBeTruthy();
        await waitFor(() => expect(input("url")?.value).toBe("http://old:3000"));
    });

    describe("a secret setting", () => {
        const SECRET_VIEW: IAppSettingsView = {
            schema: {
                url: setting("Url", "6ad000000000000000000011", {}),
                password: setting("Password", "6af9ae13420f2b79709bad5e", { fieldType: "secret", optional: true }),
            },
            values: { url: "http://gotenberg:3000", password: { $secretStatus: "set" } },
        };

        it("shows only the status the server read, and a save of the form as read keeps the value", async () => {
            loaded = SECRET_VIEW;
            renderCard();

            expect(await screen.findByText("A value is stored")).toBeTruthy();
            expect(document.body.textContent).not.toContain("hunter2");
            fireEvent.click(screen.getByRole("button", { name: "Save" }));

            await waitFor(() => expect(puts).toHaveLength(1));
            expect(puts[0].body.values.password).toEqual({ $secretStatus: "set" });
        });

        it("sends a typed value as a set operation", async () => {
            loaded = SECRET_VIEW;
            renderCard();

            fireEvent.click(await screen.findByRole("button", { name: "Replace" }));
            const field = await waitFor(() => {
                const found = input("password");
                expect(found).toBeTruthy();
                return found as HTMLInputElement;
            });
            fireEvent.change(field, { target: { value: "hunter2" } });
            fireEvent.click(screen.getByRole("button", { name: "Save" }));

            await waitFor(() => expect(puts).toHaveLength(1));
            expect(puts[0].body.values.password).toEqual({ $secret: "set", value: "hunter2" });
        });
    });

    it("renders nothing for a viewer who is no administrator, and nothing in the system-log bar", async () => {
        // Through axios itself, so the system-log interceptor sees the answer the server gives.
        vi.mocked(Axios.get).mockRestore();
        const adapter: AxiosAdapter = async (request) => {
            throw new AxiosError("Request failed with status code 403", AxiosError.ERR_BAD_REQUEST, request, undefined, {
                data: { message: "You don't have the permission", readableOnUi: true, category: "permission" }, status: 403, statusText: "Forbidden", headers: {}, config: request,
            });
        };
        Axios.defaults.adapter = adapter;
        function LogBar() {
            const { messages } = useSystemLogMessagesState();
            return <div data-testid="log-bar">{messages.map((message) => message.message).join("|")}</div>;
        }
        render(
            <QueryClientProvider client={queryClient}>
                <SystemLogMessagesProvider>
                    <SystemLogMessagesInterceptor />
                    <LogBar />
                    <AppManageSettings app={APP} />
                </SystemLogMessagesProvider>
            </QueryClientProvider>,
        );

        await waitFor(() => expect(queryClient.getQueryState([`/apps/${APP_ID}/settings`])?.status).toBe("error"));
        expect(screen.queryByText("Settings")).toBeNull();
        expect(screen.getByTestId("log-bar").textContent).toBe("");
    });
});
