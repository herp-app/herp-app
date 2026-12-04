import type { AxiosResponse } from "axios";
import type { IUser } from "herp-types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import Axios from "axios";
import { useSetAtom } from "jotai";

/**
 * @file Unit tests of the display zone inside the real provider stack. The Initializer serves the
 * desktop and the mobile entry, so it must mount DisplayTimeZonePublisher, and the tenant switcher
 * must share its tenant-list query. Run it under a process zone like TZ=Pacific/Auckland.
 */

// No cookie refresh at import, and a local-only root context.
window.history.replaceState(null, "", "/install");

vi.mock("./utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// jsdom has no matchMedia.
vi.mock("./utils/useThemeDetector", () => ({ useThemeDetector: () => false }));

const { default: Initializer } = await import("./Initializer");
const { default: TenantSwitcher } = await import("./components/app/TenantSwitcher");
const { useDisplayTimeZone } = await import("./utils/displayTimeZone");
const { userAtom } = await import("./components/user/UserContext");
const { selectedTenantAtom } = await import("./app/AppContext");
const { queryClient } = await import("./utils/queryClient");

const TOKYO = "Content__system__tenants.6add8df6c23a17a953bb0991";
const BERLIN = "Content__system__tenants.6add8df6c23a17a953bb0992";

/** The first tenant has another zone than the selected one. */
const TENANTS = [
    { _hid: TOKYO, name: "tokyo", title: "Tokyo", timezone: "Asia/Tokyo" },
    { _hid: BERLIN, name: "berlin", title: "Berlin", timezone: "Europe/Berlin" },
];

const USER: IUser = {
    _hid: "Content__system__users.6add8df531ab275702ae3b9f",
    username: "gina",
    realName: "",
    email: "",
    language: "en",
    password: "",
    roles: [],
};

function ok<T>(data: T): AxiosResponse<T> {
    return { data, status: 200, statusText: "OK", headers: {}, config: { headers: Axios.defaults.headers.common } } as AxiosResponse<T>;
}

/** How often the tenant list was asked for. */
function tenantRequests(): number {
    return vi.mocked(Axios.get).mock.calls.filter(([url]) => String(url).endsWith("/content/system/tenants")).length;
}

/** Signs the user in and selects the Berlin tenant in the store of the session scope. */
function SignIn() {
    const setUser = useSetAtom(userAtom);
    const setTenant = useSetAtom(selectedTenantAtom);
    useEffect(() => {
        setTenant(BERLIN);
        setUser(USER);
    }, [setUser, setTenant]);
    return null;
}

/** Shows the display zone like a date widget would read it. */
function Consumer() {
    return <span data-testid="zone">{useDisplayTimeZone()}</span>;
}

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Axios, "get").mockImplementation(async (url: string) => {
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

describe("Initializer display zone", () => {
    it("gives a consumer the zone of the selected tenant", async () => {
        render(
            <Initializer rootSync={false}>
                <SignIn />
                <Consumer />
            </Initializer>,
        );
        await waitFor(() => expect(screen.getByTestId("zone").textContent).toBe("Europe/Berlin"));
    });

    it("asks for the tenant list once with the tenant switcher on the page", async () => {
        render(
            <Initializer rootSync={false}>
                <SignIn />
                <TenantSwitcher />
                <Consumer />
            </Initializer>,
        );
        await waitFor(() => expect(screen.getByTestId("zone").textContent).toBe("Europe/Berlin"));
        await waitFor(() => expect(screen.getByText("Berlin")).toBeDefined());
        expect(tenantRequests()).toBe(1);
    });
});
