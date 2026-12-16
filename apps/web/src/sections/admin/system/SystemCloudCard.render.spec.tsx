import type { ICloudConnectStatus } from "herp-core";
import type { IListResponse } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import type { ICloudCardTenant } from "./cloudConnectStatus";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "../../../../test/util/test-utils";
import { queryClient } from "../../../utils/queryClient";
import SystemCloudCard from "./SystemCloudCard";
import { cloudCardActionsOf, cloudStatusOf, cloudStatusRefetchInterval, suggestedInstanceName } from "./cloudConnectStatus";

/**
 * @file The Cloud Connect card against a fake api: hidden where Cloud Connect is off, the pairing form,
 * the rows of a paired instance, the tunnel switch, reconnect and disconnect, and the card's helpers.
 */

// Translated as is, with the replacements filled in: the real hook reports every unknown string to
// the backend.
vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string, replace?: Record<string, unknown>) =>
        Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
}));

const NOT_PAIRED: ICloudConnectStatus = {
    available: true,
    problems: [],
    canManage: true,
    identity: "none",
    entitlement: { state: "none" },
    tunnel: { enabled: true, state: "idle", since: "2026-10-15T08:00:00.000Z", inFlight: 0 },
    clockOffsetMs: {},
};

const PAIRED: ICloudConnectStatus = {
    ...NOT_PAIRED,
    identity: "ready",
    instanceId: "Instance.6acdbad5d35ae2c62c534ca9",
    pairing: {
        slug: "acme",
        accountId: "acc_6acdbad5",
        accountName: "Acme Ltd",
        label: "Acme Print",
        pairedAt: "2026-10-01T08:00:00.000Z",
    },
    entitlement: {
        state: "valid",
        features: { "relay": true, "relay.requestsPerDay": 5000, "seats": 25 },
        validUntil: "2026-10-16T08:00:00.000Z",
        refreshedAt: "2026-10-15T08:00:00.000Z",
    },
    tunnel: { enabled: true, state: "online", since: "2026-10-15T08:00:00.000Z", inFlight: 0 },
    activeUsers: 12,
};

/** The tenant list as the api sends it: last changed first, so the oldest is not the first. */
const TENANTS: IListResponse<ICloudCardTenant> = {
    length: 2,
    data: [
        { _hid: "Content__system__tenants.6acdbad5d35ae2c62c534cb2", title: "Newer GmbH", createdAt: "2025-03-01T00:00:00.000Z" },
        { _hid: "Content__system__tenants.6acdbad5d35ae2c62c534cb1", title: "  Hoffmann Druck  ", createdAt: "2024-01-01T00:00:00.000Z" },
    ],
};

type Method = "get" | "post" | "put" | "delete";
type Answer = { status: number; data: unknown };
type Handler = (body: unknown) => Answer;

/** The api as the card sees it: one handler per method and path; anything else is a 404. */
class FakeApi {
    public readonly calls: Array<{ method: Method; url: string; body?: unknown }> = [];
    private readonly _handlers = new Map<string, Handler>();

    public on(method: Method, url: string, answer: Answer | Handler): this {
        this._handlers.set(`${method} ${url}`, typeof answer === "function" ? answer : () => answer);
        return this;
    }

    public async answer(method: Method, url: string, body?: unknown): Promise<AxiosResponse<unknown>> {
        this.calls.push({ method, url, ...(body !== undefined ? { body } : {}) });
        const path = url.split("?")[0];
        const answer = this._handlers.get(`${method} ${path}`)?.(body) ?? { status: 404, data: { message: "Not Found" } };
        const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
        const response: AxiosResponse<unknown> = { data: answer.data, status: answer.status, statusText: "", headers: {}, config };
        if (answer.status >= 400) {
            throw new AxiosError(`Request failed with status code ${answer.status}`, "ERR_BAD_REQUEST", config, undefined, response);
        }
        return response;
    }

    public callsTo(method: Method, path: string) {
        return this.calls.filter((call) => call.method === method && call.url.split("?")[0] === path);
    }
}

let api: FakeApi;

beforeEach(() => {
    api = new FakeApi();
    vi.spyOn(Axios, "get").mockImplementation(((url: string) => api.answer("get", url)) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation(((url: string, body?: unknown) => api.answer("post", url, body)) as unknown as typeof Axios.post);
    vi.spyOn(Axios, "put").mockImplementation(((url: string, body?: unknown) => api.answer("put", url, body)) as unknown as typeof Axios.put);
    vi.spyOn(Axios, "delete").mockImplementation(((url: string) => api.answer("delete", url)) as unknown as typeof Axios.delete);
    // The tenants come through useContent, which keeps the client's default retries; a refused
    // read must settle at once here.
    queryClient.setDefaultOptions({ queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

function renderCard() {
    return render(<QueryClientProvider client={queryClient}><SystemCloudCard /></QueryClientProvider>);
}

/** Lets pending queries and state updates settle. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

async function inputOf(label: RegExp): Promise<HTMLInputElement> {
    return await screen.findByLabelText(label) as HTMLInputElement;
}

/** A boolean field: a herp-ui Switch, named by the field's label, its state in `aria-checked`. */
async function switchOf(label: RegExp): Promise<HTMLElement> {
    return await screen.findByRole("switch", { name: label });
}

describe("SystemCloudCard", () => {
    it("renders nothing where Cloud Connect is off: no route, or the web app's page answering the unknown path", async () => {
        const off = renderCard();
        await waitFor(() => expect(api.callsTo("get", "/api/cloud/status")).toHaveLength(1));
        await settle();
        expect(off.container.textContent).toBe("");
        off.unmount();
        queryClient.clear();

        api.on("get", "/api/cloud/status", { status: 200, data: "<!doctype html><html><body><div id=\"root\"></div></body></html>" });
        const spa = renderCard();
        await waitFor(() => expect(api.callsTo("get", "/api/cloud/status")).toHaveLength(2));
        await settle();
        expect(spa.container.textContent).toBe("");
    });

    it("shows one quiet line when the state cannot be read", async () => {
        api.on("get", "/api/cloud/status", { status: 403, data: { message: "Permission denied" } });
        renderCard();
        expect(await screen.findByText("The Cloud Connect state is not readable — the permission is missing or the api failed.")).toBeTruthy();
        expect(screen.queryByText("Cloud Connect")).toBeNull();
    });

    it("pairs an unpaired instance with the default tenant's title suggested and the input trimmed", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: NOT_PAIRED })
            .on("get", "/api/content/system/tenants", { status: 200, data: TENANTS })
            .on("post", "/api/cloud/claim", { status: 200, data: PAIRED });
        renderCard();

        expect(await screen.findByText("Not paired")).toBeTruthy();
        const label = await inputOf(/Instance name/);
        expect(label.value).toBe("Hoffmann Druck");
        expect(screen.getByText("herp Cloud receives the number of active users of this installation with every refresh.")).toBeTruthy();

        fireEvent.change(await inputOf(/Pairing code/), { target: { value: "  ABCD-1234  " } });
        fireEvent.click(screen.getByRole("button", { name: "Pair" }));

        await waitFor(() => expect(api.callsTo("post", "/api/cloud/claim")).toHaveLength(1));
        expect(api.callsTo("post", "/api/cloud/claim")[0].body).toEqual({ code: "ABCD-1234", label: "Hoffmann Druck" });
        // The answer is the new state: the pairing replaces the form.
        expect(await screen.findByText("acme.cloud.herp.app")).toBeTruthy();
        expect(screen.getByText("Paired")).toBeTruthy();
        expect(screen.queryByLabelText(/Pairing code/)).toBeNull();
        expect(screen.queryByText("herp Cloud receives the number of active users of this installation with every refresh.")).toBeNull();
    });

    it("keeps the form and shows the refusal in place when the cloud refuses the code", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: NOT_PAIRED })
            .on("get", "/api/content/system/tenants", { status: 200, data: TENANTS })
            .on("post", "/api/cloud/claim", { status: 400, data: { message: "The pairing code is not valid or has expired.", code: "pairing-code-invalid", readableOnUi: false } });
        renderCard();

        fireEvent.change(await inputOf(/Pairing code/), { target: { value: "WRONG" } });
        fireEvent.click(screen.getByRole("button", { name: "Pair" }));

        const alert = await screen.findByRole("alert");
        expect(within(alert).getByText("The pairing code is not valid or has expired.")).toBeTruthy();
        expect(await inputOf(/Pairing code/)).toBeTruthy();
        await waitFor(() => expect((screen.getByRole("button", { name: "Pair" }) as HTMLButtonElement).disabled).toBe(false));
    });

    it("sends nothing while the code is missing or the instance name is empty or too long", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: NOT_PAIRED })
            .on("get", "/api/content/system/tenants", { status: 200, data: TENANTS });
        renderCard();

        fireEvent.click(await screen.findByRole("button", { name: "Pair" }));
        await settle();
        fireEvent.change(await inputOf(/Pairing code/), { target: { value: "ABCD-1234" } });
        fireEvent.change(await inputOf(/Instance name/), { target: { value: "" } });
        fireEvent.click(screen.getByRole("button", { name: "Pair" }));
        await settle();
        expect(screen.getAllByText("This field is required").length).toBeGreaterThan(0);

        // The console takes at most 80 characters.
        fireEvent.change(await inputOf(/Instance name/), { target: { value: "x".repeat(81) } });
        fireEvent.click(screen.getByRole("button", { name: "Pair" }));
        await settle();
        expect(screen.getByText("This field can not have more than 80 characters")).toBeTruthy();

        expect(api.callsTo("post", "/api/cloud/claim")).toHaveLength(0);
    });

    it("suggests the host name when the tenants cannot be read", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: NOT_PAIRED })
            .on("get", "/api/content/system/tenants", { status: 403, data: { message: "Permission denied" } });
        renderCard();

        expect((await inputOf(/Instance name/)).value).toBe(window.location.hostname);
    });

    it("shows the problems and no form where the core cannot take part", async () => {
        const problem = "This core has no herp Cloud signing key yet, so it cannot be paired.";
        api.on("get", "/api/cloud/status", { status: 200, data: { ...NOT_PAIRED, available: false, problems: [problem] } });
        renderCard();

        expect(await screen.findByText(problem)).toBeTruthy();
        expect(screen.getByText("Not paired")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Pair" })).toBeNull();
        expect(api.callsTo("get", "/api/content/system/tenants")).toHaveLength(0);
    });

    it("shows a paired, online instance as rows and offers to disconnect, not to reconnect", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: PAIRED });
        renderCard();

        expect(await screen.findByText("acme.cloud.herp.app")).toBeTruthy();
        expect(screen.getByText("Acme Ltd")).toBeTruthy();
        expect(screen.getByText("Acme Print")).toBeTruthy();
        expect(screen.getByText("Online")).toBeTruthy();
        expect(screen.getByText("Valid")).toBeTruthy();
        expect(screen.getByText("Public API")).toBeTruthy();
        expect(screen.getByText("5000 requests per day")).toBeTruthy();
        expect(screen.getByText("12 of 25")).toBeTruthy();
        expect(screen.getByText("Instance.6acdbad5d35ae2c62c534ca9")).toBeTruthy();
        // Situational: rows without a value stay away.
        expect(screen.queryByText("Reason")).toBeNull();
        expect(screen.queryByText("Next attempt")).toBeNull();
        expect(screen.queryByText("Last refresh error")).toBeNull();

        expect(screen.getByRole("button", { name: "Disconnect" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
        expect((await switchOf(/Reachable from outside/)).getAttribute("aria-checked")).toBe("true");
    });

    it("switches the tunnel off at the operator's word and says why it is down", async () => {
        const off: ICloudConnectStatus = { ...PAIRED, tunnel: { enabled: false, state: "stopped", since: "2026-10-15T08:05:00.000Z", reason: "disabled", message: "The tunnel is switched off.", inFlight: 0 } };
        api.on("get", "/api/cloud/status", { status: 200, data: PAIRED })
            .on("put", "/api/cloud/tunnel", { status: 200, data: off });
        renderCard();

        fireEvent.click(await switchOf(/Reachable from outside/));

        await waitFor(() => expect(api.callsTo("put", "/api/cloud/tunnel")).toEqual([expect.objectContaining({ body: { enabled: false } })]));
        expect(await screen.findByText("Switched off")).toBeTruthy();
        expect((await switchOf(/Reachable from outside/)).getAttribute("aria-checked")).toBe("false");
    });

    it("shows a viewer who does not manage Cloud Connect the state and no actions", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: { ...PAIRED, canManage: false, tunnel: { ...PAIRED.tunnel, state: "stopped", reason: "transport" } } });
        const paired = renderCard();

        expect(await screen.findByText("Stopped")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
        expect(screen.queryByRole("switch", { name: /Reachable from outside/ })).toBeNull();
        paired.unmount();
        queryClient.clear();

        api.on("get", "/api/cloud/status", { status: 200, data: { ...NOT_PAIRED, canManage: false } });
        renderCard();
        expect(await screen.findByText("Not paired")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Pair" })).toBeNull();
        expect(screen.queryByLabelText(/Pairing code/)).toBeNull();
    });

    it("names an instance the cloud no longer knows, and reconnects it on request", async () => {
        const unknown: ICloudConnectStatus = {
            ...PAIRED,
            problems: ["herp Cloud has not known this instance since 2026-10-14T08:00:00.000Z. The pairing is kept; disconnect to forget it."],
            entitlement: { ...PAIRED.entitlement, state: "grace", lastError: "herp Cloud does not know this instance." },
            tunnel: { enabled: true, state: "stopped", since: "2026-10-14T08:00:00.000Z", reason: "instance-unknown", message: "herp Cloud no longer knows this instance.", inFlight: 0 },
        };
        api.on("get", "/api/cloud/status", { status: 200, data: unknown })
            .on("post", "/api/cloud/reconnect", { status: 200, data: { ...PAIRED, tunnel: { ...PAIRED.tunnel, state: "connecting" } } });
        renderCard();

        expect(await screen.findByText("Unknown to the cloud")).toBeTruthy();
        expect(screen.getByText("Unknown to herp Cloud")).toBeTruthy();
        expect(screen.getByText("Grace period")).toBeTruthy();
        expect(screen.getByText("herp Cloud does not know this instance.")).toBeTruthy();
        expect(screen.getByText(unknown.problems[0])).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
        await waitFor(() => expect(api.callsTo("post", "/api/cloud/reconnect")).toHaveLength(1));
        expect(await screen.findByText("Connecting")).toBeTruthy();
        expect(screen.getByText("Paired")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    });

    it("disconnects only after the confirmation, and shows the form again", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: PAIRED })
            .on("get", "/api/content/system/tenants", { status: 200, data: TENANTS })
            .on("delete", "/api/cloud/claim", { status: 200, data: { ...NOT_PAIRED, identity: "ready", instanceId: PAIRED.instanceId } });
        renderCard();

        fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
        // Gone, not only closing: while it fades out, the dialog's own button is the one in reach.
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        expect(api.callsTo("delete", "/api/cloud/claim")).toHaveLength(0);

        fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Disconnect" }));

        await waitFor(() => expect(api.callsTo("delete", "/api/cloud/claim")).toHaveLength(1));
        expect(await screen.findByText("Not paired")).toBeTruthy();
        expect(await inputOf(/Pairing code/)).toBeTruthy();
        expect(screen.queryByText("acme.cloud.herp.app")).toBeNull();
    });

    it("reports a failed disconnect in place and keeps the pairing", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: PAIRED })
            .on("delete", "/api/cloud/claim", { status: 503, data: { message: "herp Cloud did not answer; the pairing is kept.", code: "cloud-unreachable", readableOnUi: false } });
        renderCard();

        fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Disconnect" }));

        expect(within(await screen.findByRole("alert")).getByText("herp Cloud did not answer; the pairing is kept.")).toBeTruthy();
        expect(screen.getByText("acme.cloud.herp.app")).toBeTruthy();
    });

    it("offers to forget a pairing whose key is missing, but no reconnect", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: {
            ...PAIRED,
            identity: "key-missing",
            tunnel: { state: "stopped", since: "2026-10-15T08:00:00.000Z", reason: "identity", message: "The instance key is missing or wrong.", inFlight: 0 },
        } });
        renderCard();

        expect(await screen.findByText("The instance key is missing or wrong")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Disconnect" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    });

    it("shows when the next attempt is due while the tunnel waits", async () => {
        api.on("get", "/api/cloud/status", { status: 200, data: {
            ...PAIRED,
            tunnel: { enabled: true, state: "backoff", since: "2026-10-15T08:00:00.000Z", reconnectAt: "2026-10-15T08:00:30.000Z", reason: "heartbeat-timeout", message: "The relay did not answer the heartbeat.", inFlight: 0 },
        } });
        renderCard();

        expect(await screen.findByText("Reconnecting")).toBeTruthy();
        expect(screen.getByText("The relay stopped answering")).toBeTruthy();
        expect(screen.getByText("Next attempt")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Reconnect" })).toBeTruthy();
    });
});

describe("cloudConnectStatus", () => {
    it("takes only a status for an answer", () => {
        expect(cloudStatusOf(PAIRED)).toBe(PAIRED);
        expect(cloudStatusOf("<!doctype html>")).toBeNull();
        expect(cloudStatusOf({ message: "Not Found" })).toBeNull();
        expect(cloudStatusOf(null)).toBeNull();
    });

    it("asks again soon only while the tunnel moves", () => {
        expect(cloudStatusRefetchInterval({ ...PAIRED, tunnel: { ...PAIRED.tunnel, state: "backoff" } })).toBe(10_000);
        expect(cloudStatusRefetchInterval({ ...PAIRED, tunnel: { ...PAIRED.tunnel, state: "disconnecting" } })).toBe(10_000);
        expect(cloudStatusRefetchInterval(PAIRED)).toBe(60_000);
        expect(cloudStatusRefetchInterval(null)).toBe(false);
        expect(cloudStatusRefetchInterval(undefined)).toBe(false);
    });

    it("offers no action that the core would refuse", () => {
        expect(cloudCardActionsOf({ ...PAIRED, identity: "key-mismatch", available: false })).toEqual({ pair: false, reconnect: false, disconnect: false, tunnel: true });
        expect(cloudCardActionsOf({ ...PAIRED, tunnel: { ...PAIRED.tunnel, state: "disconnecting" } })).toEqual({ pair: false, reconnect: false, disconnect: false, tunnel: false });
        expect(cloudCardActionsOf({ ...NOT_PAIRED }).tunnel).toBe(false);
        expect(cloudCardActionsOf({ ...PAIRED, available: false, identity: "key-missing" }).disconnect).toBe(true);
        expect(cloudCardActionsOf({ ...NOT_PAIRED, available: false }).pair).toBe(false);
    });

    it("suggests the oldest tenant's title within the label limit, or the host name", () => {
        expect(suggestedInstanceName(TENANTS.data, "erp.example.com")).toBe("Hoffmann Druck");
        expect(suggestedInstanceName([], " erp.example.com ")).toBe("erp.example.com");
        expect(suggestedInstanceName([{ _hid: "Content__system__tenants.6acdbad5d35ae2c62c534cb1", title: " ", createdAt: "2024-01-01T00:00:00.000Z" }], "erp.example.com")).toBe("erp.example.com");
        expect(suggestedInstanceName([{ _hid: "Content__system__tenants.6acdbad5d35ae2c62c534cb1", title: "x".repeat(81) }], "erp.example.com")).toBe("x".repeat(80));
        // Within what the form's check (UTF-16 units) and the api (code points) both take, and no
        // character split: two units per emoji leave room for 40.
        expect(suggestedInstanceName([{ _hid: "Content__system__tenants.6acdbad5d35ae2c62c534cb1", title: "\u{1F600}".repeat(81) }], "erp.example.com")).toBe("\u{1F600}".repeat(40));
    });
});
