import type { AxiosResponse } from "axios";
import type { MobileInit, PageBridge } from "./bridge/pageBridge";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Axios from "axios";

/**
 * @file Unit tests of MobileApp: the `init` tenant survives a different last user, a stored tenant
 * is dropped without one, Retry after a failed boot, the shell's back/resume during boot, a job the
 * page fires goes to the shell as `jobFired`, the bundle list is prefetched with a quiet 403 once
 * the user info is there, and the device atom reads `mobile` below the entry.
 */

const PREVIOUS_USER = "User.65f000000000000000000001";
const PHONE_USER = "User.65f000000000000000000002";
const DESKTOP_TENANT = "Content__system__tenants.65f0000000000000000000d1";
const SHELL_TENANT = "Content__system__tenants.65f0000000000000000000a1";
const CONTENT_HID = "Content__shop__order.65f000000000000000000009";

// The page runs as /mobile.html (no cookie refresh), and a desktop session left its tenant and
// user behind in this storage — all before the app modules read them at load.
window.history.replaceState(null, "", "/mobile.html");
localStorage.setItem("ui", JSON.stringify({ selectedTenant: DESKTOP_TENANT }));

vi.mock("../utils/useSharedDocument", () => ({
    useSharedDocument: () => ({ document: undefined, updateDocument: () => undefined }),
}));
// jsdom has no matchMedia; the Initializer asks for the OS scheme even with a fixed theme.
vi.mock("../utils/useThemeDetector", () => ({ useThemeDetector: () => true }));
vi.mock("../app/useLiveQueryRefresh", () => ({ default: () => undefined }));
vi.mock("./auth/createMobileRefreshHandler", () => ({
    postMediaCookie: vi.fn(async () => undefined),
    createMobileRefreshHandler: () => async () => undefined,
}));
vi.mock("./screens/DisplayScreen", async () => {
    const { useAtomValue } = await import("jotai");
    const { deviceAtom, selectedTenantAtom } = await import("../app/AppContext");
    const { userAtom } = await import("../components/user/UserContext");
    const { default: useRegisterFiredJob } = await import("../components/workflowTasks/useRegisterFiredJob");
    return {
        default: function ScreenProbe() {
            const tenant = useAtomValue(selectedTenantAtom);
            const user = useAtomValue(userAtom);
            const device = useAtomValue(deviceAtom);
            const registerFiredJob = useRegisterFiredJob();
            return (
                <>
                    <div data-testid="screen">{`${String(user._hid)}|${tenant ?? "-"}`}</div>
                    <div data-testid="device">{device}</div>
                    <button type="button" onClick={() => registerFiredJob("job-42")}>fire</button>
                </>
            );
        },
    };
});

const { default: MobileApp, startMobileSession } = await import("./MobileApp");
const { postMediaCookie } = await import("./auth/createMobileRefreshHandler");
const { queryClient } = await import("../utils/queryClient");

function initMessage(tenant?: string): MobileInit {
    return {
        v: 1,
        type: "init",
        session: "0123456789abcdef0123456789abcdef",
        token: "token-1",
        expiresIn: 150,
        ...(tenant ? { tenant } : {}),
        screen: { kind: "display", contentHid: CONTENT_HID },
        features: [],
    };
}

function fakeBridge(init: MobileInit): PageBridge {
    return {
        init: Promise.resolve(init),
        post: vi.fn(() => true),
        requestToken: vi.fn(async () => undefined),
        subscribe: vi.fn(() => () => undefined),
    };
}

function ok<T>(data: T): AxiosResponse<T> {
    return { data, status: 200, statusText: "OK", headers: {}, config: { headers: Axios.defaults.headers.common } } as AxiosResponse<T>;
}

beforeEach(() => {
    vi.spyOn(Axios, "get").mockImplementation(async (url: string) => {
        if (url.endsWith("/users/info")) {
            return ok({ user: { _hid: PHONE_USER, username: "gina", language: "en", roles: [] }, adminMode: false });
        }
        if (url.includes("/translations/")) return ok({ strings: {} });
        if (url.endsWith("/bundles")) return ok({ data: [], length: 0 });
        throw new Error(`unexpected GET ${url}`);
    });
    // Missing-translation reports and anything else posted: never on the network.
    vi.spyOn(Axios, "post").mockResolvedValue(ok({}));
    vi.mocked(postMediaCookie).mockClear();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe("MobileApp", () => {
    it("keeps the shell's tenant when the user differs from the stored lastUser", async () => {
        localStorage.setItem("lastUser", PREVIOUS_USER);
        const init = initMessage(SHELL_TENANT);
        const bridge = fakeBridge(init);
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        await waitFor(() => expect(screen.getByTestId("screen").textContent).toBe(`${PHONE_USER}|${SHELL_TENANT}`));
        // The user switch did run: it cleared the previous user's workspace storage.
        expect(localStorage.getItem("ui")).toBeNull();
        expect(localStorage.getItem("lastUser")).toBe(PHONE_USER);
        // The media cookie was set with the shell's token before the screen mounted.
        expect(postMediaCookie).toHaveBeenCalledWith("token-1");
    });

    it("drops a tenant left in storage when the shell sends none", async () => {
        localStorage.setItem("lastUser", PHONE_USER);
        const init = initMessage();
        const bridge = fakeBridge(init);
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        await waitFor(() => expect(screen.getByTestId("screen").textContent).toBe(`${PHONE_USER}|-`));
    });

    it("shows a retry when the user cannot be loaded, and reports the screen as settled", async () => {
        vi.mocked(Axios.get).mockRejectedValueOnce(new Error("offline"));
        const init = initMessage(SHELL_TENANT);
        const bridge = fakeBridge(init);
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        const retry = await screen.findByRole("button", { name: "Retry" });
        await waitFor(() => expect(bridge.post).toHaveBeenCalledWith({ type: "loaded" }));
        fireEvent.click(retry);
        await waitFor(() => expect(screen.getByTestId("screen").textContent).toBe(`${PHONE_USER}|${SHELL_TENANT}`));
    });

    it("answers the shell's back with close and retries the boot on resume while the boot failed", async () => {
        vi.mocked(Axios.get).mockRejectedValueOnce(new Error("offline"));
        const init = initMessage(SHELL_TENANT);
        const bridge = fakeBridge(init);
        const listeners = new Set<Parameters<PageBridge["subscribe"]>[0]>();
        vi.mocked(bridge.subscribe).mockImplementation((listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        });
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        await screen.findByRole("button", { name: "Retry" });
        listeners.forEach((listener) => listener({ v: 1, type: "back", session: init.session }));
        expect(bridge.post).toHaveBeenCalledWith({ type: "close" });

        listeners.forEach((listener) => listener({ v: 1, type: "resume", session: init.session }));
        await waitFor(() => expect(screen.getByTestId("screen").textContent).toBe(`${PHONE_USER}|${SHELL_TENANT}`));
        // The mounted screen took over: only its lifecycle listener is left.
        expect(listeners.size).toBe(1);
    });

    it("prefetches the bundle list with a quiet 403 after the user info", async () => {
        // An earlier test of the same user left the list in the shared cache.
        queryClient.clear();
        localStorage.setItem("lastUser", PHONE_USER);
        const init = initMessage(SHELL_TENANT);
        const bridge = fakeBridge(init);
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        await waitFor(() => expect(screen.getByTestId("screen").textContent).toBe(`${PHONE_USER}|${SHELL_TENANT}`));
        const paths = vi.mocked(Axios.get).mock.calls.map(([url]) => String(url));
        const bundles = paths.findIndex((url) => url.endsWith("/bundles"));
        expect(bundles).toBeGreaterThan(paths.findIndex((url) => url.endsWith("/users/info")));
        const config = vi.mocked(Axios.get).mock.calls[bundles][1] as { quietStatuses?: number[] } | undefined;
        expect(config?.quietStatuses).toEqual([403]);
    });

    it("marks the device as mobile for everything below the entry", async () => {
        localStorage.setItem("lastUser", PHONE_USER);
        const init = initMessage(SHELL_TENANT);
        const bridge = fakeBridge(init);
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        expect((await screen.findByTestId("device")).textContent).toBe("mobile");
    });

    it("hands a job the page fired to the shell as jobFired", async () => {
        localStorage.setItem("lastUser", PHONE_USER);
        const init = initMessage(SHELL_TENANT);
        const bridge = fakeBridge(init);
        startMobileSession(bridge, init);

        render(<MobileApp bridge={bridge} init={init} />);

        fireEvent.click(await screen.findByRole("button", { name: "fire" }));
        expect(bridge.post).toHaveBeenCalledWith({ type: "jobFired", jobId: "job-42" });
    });
});
