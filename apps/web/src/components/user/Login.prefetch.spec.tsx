import type { AxiosRequestConfig, AxiosResponse } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import Axios from "axios";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the prefetches the login starts once the user info is there. The menus, the
 * personas and the bundle list are asked for right away, under the keys their readers use. The
 * bundle list asks with a quiet 403, so a role without Bundle:read sees no error.
 */

// No cookie refresh at import: the test hands the token over itself.
window.history.replaceState(null, "", "/install");

const USER_HID = "User.65f000000000000000000002";

const { default: Login } = await import("./Login");
const { setAccessToken } = await import("../../utils/tokenManager");
const { queryClient } = await import("../../utils/queryClient");

function ok<T>(data: T): AxiosResponse<T> {
    return { data, status: 200, statusText: "OK", headers: {}, config: { headers: Axios.defaults.headers.common } } as AxiosResponse<T>;
}

/** The GETs made so far: the path below the backend and the quiet statuses they carry. */
function requests(): Array<{ path: string; quietStatuses: unknown }> {
    return vi.mocked(Axios.get).mock.calls.map(([url, config]) => ({
        path: String(url).replace(/^.*\/api/, ""),
        quietStatuses: (config as (AxiosRequestConfig & { quietStatuses?: unknown }) | undefined)?.quietStatuses,
    }));
}

beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Axios, "get").mockImplementation(async (url: string) => {
        if (url.endsWith("/users/info")) {
            return ok({ user: { _hid: USER_HID, username: "gina", language: "en", roles: [] }, adminMode: false });
        }
        return ok({ data: [], length: 0 });
    });
    vi.spyOn(Axios, "post").mockResolvedValue(ok({}));
});

afterEach(async () => {
    cleanup();
    await queryClient.cancelQueries();
    queryClient.clear();
    vi.restoreAllMocks();
});

describe("Login prefetch", () => {
    it("asks for the menus, the personas and the bundle list after the user info", async () => {
        render(
            <Provider store={createStore()}>
                <Login><div>app</div></Login>
            </Provider>,
        );

        act(() => setAccessToken("token-1", 150));

        await screen.findByText("app");
        await waitFor(() => expect(requests().map((request) => request.path)).toEqual(
            expect.arrayContaining(["/menus", "/personas", "/bundles"]),
        ));
        expect(requests().find((request) => request.path === "/bundles")?.quietStatuses).toEqual([403]);
        expect(queryClient.getQueryData(["/bundles"])).toEqual({ data: [], length: 0 });
    });
});
