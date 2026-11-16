import type { IApp, IAppManifestSidecar } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import AppManageLifecycle from "./AppManageLifecycle";

/**
 * @file Spec of the sidecar part of the lifecycle card. A managed app with sidecars shows the
 * sidecar containers that run on this host (the record), not the stored choice. When the choice
 * differs from them, the card says that the next redeploy applies it. An installed app with optional
 * sidecars has a button that opens the dialog to change the choice. An app without optional sidecars
 * has no such button. An optional sidecar that did not start is named apart from the ones that run.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    // Like the real one: each key of `replace` in the text becomes its value.
    useT: () => (input: string, replace?: Record<string, unknown>) =>
        Object.entries(replace ?? {}).reduce((text, [key, value]) => text.split(key).join(String(value)), input),
}));

vi.mock("../../wizards/AppInstallProgress", () => ({ default: () => null }));
vi.mock("./AppManagePorts", () => ({ default: () => null, formatPort: () => "" }));
vi.mock("./AppManagePublicApi", () => ({ default: () => null }));
vi.mock("./AppManageSidecars", () => ({
    default: ({ open }: { open: boolean }) => (open ? <div>Sidecar dialog</div> : null),
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const APP_ID = "App.6af985b88aca89115f880039";
const GOTENBERG: IAppManifestSidecar = { name: "gotenberg", label: "Gotenberg", image: "gotenberg/gotenberg:8.5.0" };
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", image: "dperson/samba:1.0", required: false };
const EXTRA: IAppManifestSidecar = { name: "extra", label: "Extra", image: "extra/extra:1.0", required: false, enabledByDefault: true };
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0",
    installed: true, managed: true, sidecars: [GOTENBERG, SAMBA, EXTRA], sidecarsEnabled: { samba: true, extra: false },
    sidecarContainers: [
        { name: "gotenberg", containerId: "c1", containerStatus: "running" },
        { name: "samba", containerId: "c2", containerStatus: "running" },
    ],
};
const REDEPLOY_HINT = "A changed choice takes effect at the next redeploy.";

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

beforeEach(() => {
    vi.spyOn(Axios, "get").mockImplementation((async () => respond({})) as unknown as typeof Axios.get);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderCard = (app: IApp) => render(
    <QueryClientProvider client={queryClient}>
        <AppManageLifecycle app={app} onChanged={() => undefined} />
    </QueryClientProvider>,
);

describe("AppManageLifecycle sidecars", () => {
    it("shows the sidecars that run and opens the dialog to change the choice", () => {
        renderCard(APP);

        expect(screen.getByText("Sidecars")).toBeTruthy();
        expect(screen.getByText("Gotenberg, Samba")).toBeTruthy();
        expect(screen.queryByText(REDEPLOY_HINT)).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Choose sidecars" }));
        expect(screen.getByText("Sidecar dialog")).toBeTruthy();
    });

    it("names the sidecar containers that run, not the choice that waits for a redeploy", () => {
        // Saved without a redeploy: Samba is switched off and Extra on, but the old containers still run.
        renderCard({ ...APP, sidecarsEnabled: { samba: false, extra: true } });

        expect(screen.getByText("Gotenberg, Samba")).toBeTruthy();
        expect(screen.getByText(REDEPLOY_HINT)).toBeTruthy();
    });

    it("says that none runs when the record has no sidecar containers", () => {
        renderCard({ ...APP, sidecarContainers: undefined });

        expect(screen.getByText("None runs")).toBeTruthy();
        expect(screen.getByText(REDEPLOY_HINT)).toBeTruthy();
    });

    it("has no hint for an app that is not installed", () => {
        renderCard({ ...APP, installed: false, sidecarContainers: undefined });

        expect(screen.getByText("None runs")).toBeTruthy();
        expect(screen.queryByText(REDEPLOY_HINT)).toBeNull();
    });

    it("names an optional sidecar that did not start apart from the ones that run", () => {
        renderCard({
            ...APP,
            sidecarContainers: [
                { name: "gotenberg", containerId: "c1", containerStatus: "running" },
                { name: "samba", containerId: "", containerStatus: "failed" },
            ],
        });

        expect(screen.getByText("Gotenberg")).toBeTruthy();
        expect(screen.getByText("Did not start: Samba. See the system log.")).toBeTruthy();
        // It was tried, so no choice waits for a redeploy.
        expect(screen.queryByText(REDEPLOY_HINT)).toBeNull();
    });

    it("has no button for an app without optional sidecars", () => {
        renderCard({
            ...APP, sidecars: [GOTENBERG], sidecarsEnabled: undefined,
            sidecarContainers: [{ name: "gotenberg", containerId: "c1", containerStatus: "running" }],
        });

        expect(screen.getByText("Gotenberg")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Choose sidecars" })).toBeNull();
    });
});
