import type { AxiosRequestConfig, AxiosResponse } from "axios";
import type { IUser } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import Axios from "axios";
import type { ReactNode } from "react";
import { Provider, createStore, useAtomValue } from "jotai";

/**
 * @file Unit tests of the display zone in the web. The publisher DisplayTimeZonePublisher sets the
 * zone and useDisplayTimeZone only reads it. The zone of the user wins, then the zone of the
 * selected tenant, then "UTC". The zone of the browser is never used, so run this spec under a
 * process zone like TZ=Pacific/Auckland. The tenant list is asked for once, and only while a user
 * is signed in. A consumer never renders with an old zone once the user or the tenant changed, and
 * a spec or a preview can set a fixed zone. useTenantTimeZone gives the zone of the selected
 * tenant alone, and undefined until it is known. When the tenant list is forbidden, the publisher
 * asks /users/info for the selected tenant, so such a role gets the tenant zone instead of UTC.
 */

// No cookie refresh at import: the test signs the user in itself.
window.history.replaceState(null, "", "/install");

const { default: DisplayTimeZonePublisher } = await import("../app/dataContext/DisplayTimeZonePublisher");
const { useDisplayTimeZone, useTenantTimeZone, displayTimeZoneAtom } = await import("./displayTimeZone");
const { userAtom, loadUserInfoAtom } = await import("../components/user/UserContext");
const { selectedTenantAtom } = await import("../app/AppContext");
const { queryClient } = await import("./queryClient");

type Tenant = { _hid: string; name: string; title: string; timezone?: string };
type JotaiStore = ReturnType<typeof createStore>;

const TOKYO = "Content__system__tenants.6add8df6c23a17a953bb0991";
const BERLIN = "Content__system__tenants.6add8df6c23a17a953bb0992";
const NO_ZONE = "Content__system__tenants.6add8df6c23a17a953bb0993";
const BAD_ZONE = "Content__system__tenants.6add8df6c23a17a953bb0994";

/** The first tenant has another zone than the selected one, so a lookup of the first one fails. */
const TENANTS: Tenant[] = [
    { _hid: TOKYO, name: "tokyo", title: "Tokyo", timezone: "Asia/Tokyo" },
    { _hid: BERLIN, name: "berlin", title: "Berlin", timezone: "Europe/Berlin" },
    { _hid: NO_ZONE, name: "none", title: "No zone" },
    { _hid: BAD_ZONE, name: "bad", title: "Bad zone", timezone: "Mars/Olympus" },
];

const SIGNED_OUT: IUser = { _hid: "", username: "", realName: "", email: "", language: "en", password: "", roles: [] };

/** A signed-in user with the given zone. */
function user(timezone?: string): IUser {
    return { ...SIGNED_OUT, _hid: "Content__system__users.6add8df531ab275702ae3b9f", username: "gina", timezone };
}

function ok<T>(data: T): AxiosResponse<T> {
    return { data, status: 200, statusText: "OK", headers: {}, config: { headers: Axios.defaults.headers.common } } as AxiosResponse<T>;
}

/** The user /users/info gives. A test changes it to play a profile save. */
let infoUser: IUser = user();

/** The tenant hid /users/info names for a request, like the api: the X-Tenant header, else the first tenant. */
function infoTenantOf(config?: AxiosRequestConfig): { _hid: string; timezone?: string } | undefined {
    const header = (config?.headers as Record<string, unknown> | undefined)?.["X-Tenant"];
    const tenant = typeof header === "string" ? TENANTS.find((item) => item._hid === header) : TENANTS[0];
    return tenant ? { _hid: tenant._hid, ...(tenant.timezone ? { timezone: tenant.timezone } : {}) } : undefined;
}

/** The X-Tenant header of every /users/info request, "-" for a request without one. */
function infoRequests(): string[] {
    return vi.mocked(Axios.get).mock.calls
        .filter(([url]) => String(url).endsWith("/users/info"))
        .map(([, config]) => String((config?.headers as Record<string, unknown> | undefined)?.["X-Tenant"] ?? "-"));
}

/** Answers the tenant list with a quiet 403, like the api for a role without read on tenants. */
function forbidTenantList(info: (config?: AxiosRequestConfig) => unknown = (config) => ({ user: infoUser, tenant: infoTenantOf(config) })) {
    vi.mocked(Axios.get).mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
        if (url.endsWith("/content/system/tenants")) throw Object.assign(new Error("Forbidden"), { config, response: { status: 403 } });
        if (url.endsWith("/users/info")) return ok(info(config));
        return ok({ data: [], length: 0 });
    });
}

/** How often the tenant list was asked for. */
function tenantRequests(): number {
    return vi.mocked(Axios.get).mock.calls.filter(([url]) => String(url).endsWith("/content/system/tenants")).length;
}

/** Shows the display zone like a date widget would read it. */
function Consumer({ index }: { index: number }) {
    const zone = useDisplayTimeZone();
    return <span data-testid={`zone-${index}`}>{zone}</span>;
}

/** Shows the tenant zone like the planner would read it, "-" while it is not known. */
function TenantConsumer() {
    return <span data-testid="tenant-zone">{useTenantTimeZone() ?? "-"}</span>;
}

/** Notes the tenant zone of every render, the first render included. */
function TenantRecorder({ seen }: { seen: Array<string | undefined> }) {
    seen.push(useTenantTimeZone());
    return null;
}

/** The tenant zone the tenant consumer shows. */
function shownTenantZone(): string {
    return screen.getByTestId("tenant-zone").textContent ?? "";
}

/** Notes the zone of every render of a consumer, the first render included. */
function Recorder({ seen }: { seen: string[] }) {
    seen.push(useDisplayTimeZone());
    return null;
}

/** The publisher once and the given children, inside the app query client and the given store. */
function renderWithPublisher(store: JotaiStore, children: ReactNode) {
    return render(
        <QueryClientProvider client={queryClient}>
            <Provider store={store}>
                <DisplayTimeZonePublisher />
                {children}
            </Provider>
        </QueryClientProvider>,
    );
}

/** The publisher once and some consumers. */
function renderZone(store: JotaiStore, consumers = 1) {
    return renderWithPublisher(store, Array.from({ length: consumers }, (_, index) => <Consumer key={index} index={index} />));
}

/** A store with a signed-in user and a selected tenant. */
function signedInStore(timezone: string | undefined, tenant: string | undefined): JotaiStore {
    const store = createStore();
    store.set(userAtom, user(timezone));
    store.set(selectedTenantAtom, tenant);
    return store;
}

/** The zone the first consumer shows. */
function shownZone(): string {
    return screen.getByTestId("zone-0").textContent ?? "";
}

/** Waits until the tenant list is in the cache. */
async function tenantsLoaded(): Promise<void> {
    await waitFor(() => expect(queryClient.getQueryData(["/content/system/tenants"])).toBeDefined());
}

beforeEach(() => {
    localStorage.clear();
    infoUser = user();
    vi.spyOn(Axios, "get").mockImplementation(async (url: string, config?: AxiosRequestConfig) => {
        if (url.endsWith("/users/info")) return ok({ user: infoUser, adminMode: false, tenant: infoTenantOf(config) });
        if (url.endsWith("/content/system/tenants")) return ok({ data: TENANTS, length: TENANTS.length });
        return ok({ data: [], length: 0 });
    });
});

afterEach(async () => {
    cleanup();
    await queryClient.cancelQueries();
    queryClient.clear();
    vi.restoreAllMocks();
});

describe("useDisplayTimeZone", () => {
    it("gives the zone of the user over the zone of the tenant", async () => {
        renderZone(signedInStore("America/New_York", BERLIN));
        await waitFor(() => expect(shownZone()).toBe("America/New_York"));
        await tenantsLoaded();
        expect(shownZone()).toBe("America/New_York");
    });

    it("gives the zone of the selected tenant when the user has none", async () => {
        renderZone(signedInStore(undefined, BERLIN));
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));
    });

    it("treats an empty zone of the user like no zone", async () => {
        renderZone(signedInStore("", BERLIN));
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));
    });

    it("gives the first tenant's zone when the selected tenant is not in the list", async () => {
        renderZone(signedInStore(undefined, "Content__system__tenants.6add8df6c23a17a953bb0999"));
        await waitFor(() => expect(shownZone()).toBe("Asia/Tokyo"));
    });

    it("gives the first tenant's zone when no tenant is selected yet", async () => {
        renderZone(signedInStore(undefined, undefined));
        await waitFor(() => expect(shownZone()).toBe("Asia/Tokyo"));
    });

    it("gives UTC before anything is known, never the zone of the browser", () => {
        renderZone(signedInStore(undefined, BERLIN));
        expect(shownZone()).toBe("UTC");
    });

    it("gives UTC in a consumer without the publisher, never the zone of the browser", () => {
        const store = signedInStore(undefined, BERLIN);
        render(
            <Provider store={store}>
                <Consumer index={0} />
            </Provider>,
        );
        expect(shownZone()).toBe("UTC");
    });

    it("gives UTC when the tenant list is empty", async () => {
        vi.mocked(Axios.get).mockImplementation(async () => ok({ data: [], length: 0 }));
        renderZone(signedInStore(undefined, BERLIN));
        await tenantsLoaded();
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(shownZone()).toBe("UTC");
    });

    it("asks for the tenant list with a quiet 403 and falls back to the user's zone without a retry", async () => {
        vi.mocked(Axios.get).mockImplementation(async (_url: string, config?: AxiosRequestConfig) => {
            throw Object.assign(new Error("Forbidden"), { config, response: { status: 403 } });
        });
        renderZone(signedInStore("America/New_York", BERLIN));
        await waitFor(() => expect(queryClient.getQueryState(["/content/system/tenants"])?.status).toBe("error"));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

        const calls = vi.mocked(Axios.get).mock.calls.filter(([url]) => String(url).endsWith("/content/system/tenants"));
        expect(calls).toHaveLength(1);
        expect((calls[0][1] as (AxiosRequestConfig & { quietStatuses?: number[] }) | undefined)?.quietStatuses).toEqual([403]);
        expect(shownZone()).toBe("America/New_York");
    });

    it("gives UTC when neither the user nor the tenant has a zone", async () => {
        renderZone(signedInStore(undefined, NO_ZONE));
        await tenantsLoaded();
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(shownZone()).toBe("UTC");
    });

    it("gives UTC when the zones of the user and the tenant are invalid", async () => {
        renderZone(signedInStore("Mars/Olympus", BAD_ZONE));
        await tenantsLoaded();
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(shownZone()).toBe("UTC");
    });

    it("skips an invalid zone of the user and gives the tenant's zone", async () => {
        renderZone(signedInStore("Mars/Olympus", BERLIN));
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));
    });

    it("follows a switch of the tenant", async () => {
        const store = signedInStore(undefined, BERLIN);
        renderZone(store);
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));

        act(() => store.set(selectedTenantAtom, TOKYO));
        await waitFor(() => expect(shownZone()).toBe("Asia/Tokyo"));

        act(() => store.set(selectedTenantAtom, NO_ZONE));
        await waitFor(() => expect(shownZone()).toBe("UTC"));
    });

    it("follows a new zone of the user after the profile reloads /users/info", async () => {
        const store = signedInStore(undefined, BERLIN);
        renderZone(store);
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));

        infoUser = user("America/New_York");
        await act(async () => { await store.set(loadUserInfoAtom); });
        await waitFor(() => expect(shownZone()).toBe("America/New_York"));

        infoUser = user(undefined);
        await act(async () => { await store.set(loadUserInfoAtom); });
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));
    });

    it("asks for the tenant list once for 20 consumers, also when some mount later", async () => {
        const store = signedInStore(undefined, BERLIN);
        const view = renderZone(store, 10);
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));

        // Later than the stale time of a content list, so a query per consumer would ask again.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1100)); });
        view.rerender(
            <QueryClientProvider client={queryClient}>
                <Provider store={store}>
                    <DisplayTimeZonePublisher />
                    {Array.from({ length: 20 }, (_, index) => <Consumer key={index} index={index} />)}
                </Provider>
            </QueryClientProvider>,
        );
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

        expect(screen.getByTestId("zone-19").textContent).toBe("Europe/Berlin");
        expect(tenantRequests()).toBe(1);
    });

    it("does not ask for the tenant list while nobody is signed in", async () => {
        const store = createStore();
        store.set(userAtom, SIGNED_OUT);
        store.set(selectedTenantAtom, BERLIN);
        renderZone(store, 3);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

        expect(tenantRequests()).toBe(0);
        expect(shownZone()).toBe("UTC");

        act(() => store.set(userAtom, user()));
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));
        expect(tenantRequests()).toBe(1);
    });

    it("drops back to UTC when the user signs out, although the list is still cached", async () => {
        const store = signedInStore(undefined, BERLIN);
        renderZone(store);
        await waitFor(() => expect(shownZone()).toBe("Europe/Berlin"));

        act(() => store.set(userAtom, SIGNED_OUT));
        await waitFor(() => expect(shownZone()).toBe("UTC"));
        expect(queryClient.getQueryData(["/content/system/tenants"])).toBeDefined();
    });

    it("gives the zone of the user without waiting for the publisher", () => {
        const store = signedInStore("America/New_York", BERLIN);
        render(
            <Provider store={store}>
                <Consumer index={0} />
            </Provider>,
        );
        expect(shownZone()).toBe("America/New_York");
    });

    it("gives the zone of the user in the first render of a consumer that mounts with the user", async () => {
        const seen: string[] = [];
        function SignedIn() {
            return useAtomValue(userAtom)._hid ? <Recorder seen={seen} /> : null;
        }
        const store = createStore();
        store.set(userAtom, SIGNED_OUT);
        store.set(selectedTenantAtom, BERLIN);
        renderWithPublisher(store, <SignedIn />);

        act(() => store.set(userAtom, user("America/New_York")));
        await tenantsLoaded();
        expect(seen[0]).toBe("America/New_York");
        expect(seen).not.toContain("UTC");
    });

    it("gives the new tenant's zone in the first render after a switch", async () => {
        const seen: string[] = [];
        function PerTenant() {
            return <Recorder key={useAtomValue(selectedTenantAtom)} seen={seen} />;
        }
        const store = signedInStore(undefined, BERLIN);
        renderWithPublisher(store, <PerTenant />);
        await waitFor(() => expect(seen.at(-1)).toBe("Europe/Berlin"));

        const before = seen.length;
        act(() => store.set(selectedTenantAtom, TOKYO));
        expect(seen.slice(before)).not.toHaveLength(0);
        expect(new Set(seen.slice(before))).toEqual(new Set(["Asia/Tokyo"]));
    });

    it("gives the new zone of the user in the first render after the profile reload", async () => {
        const seen: string[] = [];
        function PerUserZone() {
            return <Recorder key={useAtomValue(userAtom).timezone ?? "-"} seen={seen} />;
        }
        const store = signedInStore(undefined, BERLIN);
        renderWithPublisher(store, <PerUserZone />);
        await waitFor(() => expect(seen.at(-1)).toBe("Europe/Berlin"));

        const before = seen.length;
        infoUser = user("America/New_York");
        await act(async () => { await store.set(loadUserInfoAtom); });
        expect(seen.slice(before)).not.toHaveLength(0);
        expect(new Set(seen.slice(before))).toEqual(new Set(["America/New_York"]));
    });

    it("gives UTC in the first render after a sign-out, although the list is still known", async () => {
        const seen: string[] = [];
        function PerUser() {
            return <Recorder key={useAtomValue(userAtom)._hid || "-"} seen={seen} />;
        }
        const store = signedInStore(undefined, BERLIN);
        renderWithPublisher(store, <PerUser />);
        await waitFor(() => expect(seen.at(-1)).toBe("Europe/Berlin"));

        const before = seen.length;
        act(() => store.set(userAtom, SIGNED_OUT));
        expect(seen.slice(before)).not.toHaveLength(0);
        expect(new Set(seen.slice(before))).toEqual(new Set(["UTC"]));
    });

    it("lets a spec or a preview set a fixed zone, and undefined goes back to the rule", async () => {
        const store = signedInStore("Asia/Tokyo", BERLIN);
        renderZone(store);
        await tenantsLoaded();
        expect(shownZone()).toBe("Asia/Tokyo");

        act(() => store.set(displayTimeZoneAtom, "America/New_York"));
        expect(shownZone()).toBe("America/New_York");
        act(() => store.set(userAtom, user(undefined)));
        expect(shownZone()).toBe("America/New_York");

        act(() => store.set(displayTimeZoneAtom, undefined));
        expect(shownZone()).toBe("Europe/Berlin");
    });
});

describe("useTenantTimeZone", () => {
    it("is undefined until the tenant list is known, then the selected tenant's zone over the user's zone", async () => {
        renderWithPublisher(signedInStore("America/New_York", BERLIN), <TenantConsumer />);
        expect(shownTenantZone()).toBe("-");
        await waitFor(() => expect(shownTenantZone()).toBe("Europe/Berlin"));
        // A readable list needs no /users/info.
        expect(infoRequests()).toEqual([]);
    });

    it("gives the first tenant's zone when the selected tenant is not in the list", async () => {
        renderWithPublisher(signedInStore(undefined, "Content__system__tenants.6add8df6c23a17a953bb0999"), <TenantConsumer />);
        await waitFor(() => expect(shownTenantZone()).toBe("Asia/Tokyo"));
    });

    it("gives UTC for a tenant without a zone or with an invalid one, and for an empty list", async () => {
        const store = signedInStore("America/New_York", NO_ZONE);
        renderWithPublisher(store, <TenantConsumer />);
        await waitFor(() => expect(shownTenantZone()).toBe("UTC"));
        act(() => store.set(selectedTenantAtom, BAD_ZONE));
        expect(shownTenantZone()).toBe("UTC");
        cleanup();
        queryClient.clear();

        vi.mocked(Axios.get).mockImplementation(async () => ok({ data: [], length: 0 }));
        renderWithPublisher(signedInStore(undefined, BERLIN), <TenantConsumer />);
        await tenantsLoaded();
        await waitFor(() => expect(shownTenantZone()).toBe("UTC"));
    });

    it("is undefined while nobody is signed in", async () => {
        const store = signedInStore(undefined, BERLIN);
        renderWithPublisher(store, <TenantConsumer />);
        await waitFor(() => expect(shownTenantZone()).toBe("Europe/Berlin"));
        act(() => store.set(userAtom, SIGNED_OUT));
        expect(shownTenantZone()).toBe("-");
    });

    it("gives the new tenant's zone in the first render after a switch", async () => {
        const seen: Array<string | undefined> = [];
        function PerTenant() {
            return <TenantRecorder key={useAtomValue(selectedTenantAtom)} seen={seen} />;
        }
        const store = signedInStore(undefined, BERLIN);
        renderWithPublisher(store, <PerTenant />);
        await waitFor(() => expect(seen.at(-1)).toBe("Europe/Berlin"));

        const before = seen.length;
        act(() => store.set(selectedTenantAtom, TOKYO));
        expect(seen.slice(before)).not.toHaveLength(0);
        expect(new Set(seen.slice(before))).toEqual(new Set(["Asia/Tokyo"]));
    });
});

describe("the tenant zone from /users/info when the tenant list is forbidden", () => {
    it("asks /users/info for the selected tenant and gives its zone, also as display zone", async () => {
        forbidTenantList();
        renderWithPublisher(signedInStore(undefined, BERLIN), <><TenantConsumer /><Consumer index={0} /></>);
        expect(shownTenantZone()).toBe("-");
        await waitFor(() => expect(shownTenantZone()).toBe("Europe/Berlin"));
        expect(shownZone()).toBe("Europe/Berlin");
        expect(infoRequests()).toEqual([BERLIN]);
    });

    it("keeps the user's zone as display zone", async () => {
        forbidTenantList();
        renderWithPublisher(signedInStore("America/New_York", BERLIN), <><TenantConsumer /><Consumer index={0} /></>);
        await waitFor(() => expect(shownTenantZone()).toBe("Europe/Berlin"));
        expect(shownZone()).toBe("America/New_York");
    });

    it("asks without X-Tenant when no tenant is selected, then the api names the default tenant", async () => {
        forbidTenantList();
        renderWithPublisher(signedInStore(undefined, undefined), <TenantConsumer />);
        await waitFor(() => expect(shownTenantZone()).toBe("Asia/Tokyo"));
        expect(infoRequests()).toEqual(["-"]);
    });

    it("asks again after a tenant switch and never shows the old tenant's zone for the new one", async () => {
        forbidTenantList();
        const seen: Array<string | undefined> = [];
        function PerTenant() {
            return <TenantRecorder key={useAtomValue(selectedTenantAtom)} seen={seen} />;
        }
        const store = signedInStore(undefined, BERLIN);
        renderWithPublisher(store, <><PerTenant /><TenantConsumer /></>);
        await waitFor(() => expect(shownTenantZone()).toBe("Europe/Berlin"));

        const before = seen.length;
        act(() => store.set(selectedTenantAtom, TOKYO));
        await waitFor(() => expect(shownTenantZone()).toBe("Asia/Tokyo"));
        expect(seen.slice(before)).not.toContain("Europe/Berlin");
        expect(infoRequests()).toEqual([BERLIN, TOKYO]);
    });

    it("gives UTC when /users/info names no tenant or a tenant without a zone", async () => {
        forbidTenantList(() => ({ user: infoUser }));
        renderWithPublisher(signedInStore(undefined, BERLIN), <><TenantConsumer /><Consumer index={0} /></>);
        await waitFor(() => expect(infoRequests()).toHaveLength(1));
        await waitFor(() => expect(shownTenantZone()).toBe("UTC"));
        expect(shownZone()).toBe("UTC");
        cleanup();
        queryClient.clear();

        forbidTenantList();
        renderWithPublisher(signedInStore(undefined, NO_ZONE), <TenantConsumer />);
        await waitFor(() => expect(shownTenantZone()).toBe("UTC"));
    });

    it("is undefined while nobody is signed in, and asks nothing", async () => {
        forbidTenantList();
        const store = createStore();
        store.set(userAtom, SIGNED_OUT);
        store.set(selectedTenantAtom, BERLIN);
        renderWithPublisher(store, <TenantConsumer />);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(shownTenantZone()).toBe("-");
        expect(infoRequests()).toEqual([]);
    });
});
