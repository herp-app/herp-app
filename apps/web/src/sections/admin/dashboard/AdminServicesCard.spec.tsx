import type { IApp, IAppHealthStatus } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "../../../../test/util/test-utils";
import { queryClient } from "../../../utils/queryClient";
import AdminServicesCard from "./AdminServicesCard";
import AppHealthIndicator from "../apps/AppHealthIndicator";
import { appHealthQueryKey } from "../apps/appQueries";

/**
 * @file Spec of the apps card on the admin dashboard. Its health probes use the shared health key
 * of the app page and the apps table, so the global `app:state` refresh reaches the card too, and
 * a lamp next to it reads the same answer instead of asking again.
 */

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const APP_ID = "App.6af985b88aca89115f880039";
const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

describe("AdminServicesCard", () => {
    const healthUrls: Array<string> = [];

    beforeEach(() => {
        healthUrls.length = 0;
        const app = { _hid: APP_ID, name: "shipping", label: "Shipping" } as IApp;
        queryClient.setQueryData(["/apps"], { data: [app], length: 1 });
        vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
            if (url.endsWith("/health")) {
                healthUrls.push(url);
                const status: IAppHealthStatus = { online: true, checkedAt: new Date().toISOString() };
                return respond(status);
            }
            return respond({});
        }) as unknown as typeof Axios.get);
    });

    afterEach(() => {
        queryClient.clear();
        vi.restoreAllMocks();
    });

    it("probes the health under the shared key, and a lamp next to it asks no second time", async () => {
        render(
            <QueryClientProvider client={queryClient}>
                <AdminServicesCard />
                <AppHealthIndicator appId={APP_ID} compact />
            </QueryClientProvider>,
        );

        await waitFor(() => expect(queryClient.getQueryData(appHealthQueryKey(APP_ID))).toMatchObject({ online: true }));
        expect(healthUrls).toHaveLength(1);
        expect(healthUrls[0]).toContain(`/apps/${APP_ID}/health`);
    });
});
