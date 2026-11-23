import type { IApp, IAppManifestSidecar } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import AppManageSidecars from "./AppManageSidecars";

/**
 * @file Spec of the dialog on the app page that changes the choice of optional sidecars after the
 * install, with the real <Form>. Each optional sidecar has a checkbox at the stored choice or else at
 * its default. A save sends `PUT /apps/:id/sidecars` with `{ sidecars }` and says that a redeploy
 * applies it. "Save & redeploy" also redeploys and closes. A refusal shows its reason. Closing the
 * dialog forgets the message, so opening it again starts clean.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, onClose, children }: { open: boolean; label: string; onClose?: () => void; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}><button onClick={onClose}>Close dialog</button>{children}</div>
        : null),
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const APP_ID = "App.6af985b88aca89115f880039";
const GOTENBERG: IAppManifestSidecar = { name: "gotenberg", label: "Gotenberg", image: "gotenberg/gotenberg:8.5.0" };
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", image: "dperson/samba:1.0", required: false };
const EXTRA: IAppManifestSidecar = { name: "extra", label: "Extra", image: "extra/extra:1.0", required: false, enabledByDefault: true };
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: BUNDLE, name: "pdf", label: "PDF", host: "pdf", port: 6100, version: "1.0.0",
    installed: true, managed: true, sidecars: [GOTENBERG, SAMBA, EXTRA], sidecarsEnabled: { samba: true },
};

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });

const puts: Array<{ url: string; body: unknown }> = [];
let refusal: unknown;

beforeEach(() => {
    puts.length = 0;
    refusal = undefined;
    vi.spyOn(Axios, "put").mockImplementation((async (url: string, body: unknown) => {
        puts.push({ url, body });
        if (refusal) {
            throw new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond(refusal, 400));
        }
        return respond({ ...APP, sidecarsEnabled: (body as { sidecars: Record<string, boolean> }).sidecars });
    }) as unknown as typeof Axios.put);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

type Handlers = { onClose?: () => void; onChanged?: () => void; onRedeploy?: () => Promise<void> };

const dialog = (open: boolean, handlers: Handlers) => (
    <QueryClientProvider client={queryClient}>
        <AppManageSidecars
            app={APP}
            open={open}
            onClose={handlers.onClose ?? (() => undefined)}
            onChanged={handlers.onChanged ?? (() => undefined)}
            onRedeploy={handlers.onRedeploy ?? (async () => undefined)}
        />
    </QueryClientProvider>
);

const renderDialog = (handlers: Handlers = {}) => render(dialog(true, handlers));

/** The choice of an optional sidecar: a herp-ui Checkbox (the form saves later), so role `checkbox` with its state in `aria-checked`. */
const sidecarSwitch = (name: string): HTMLElement => screen.getByRole("checkbox", { name });
const isOn = (name: string): boolean => sidecarSwitch(name).getAttribute("aria-checked") === "true";

describe("AppManageSidecars", () => {
    it("shows a checkbox per optional sidecar at the stored choice or else at the default", async () => {
        renderDialog();

        await waitFor(() => expect(isOn("Samba")).toBe(true));
        expect(isOn("Extra")).toBe(true);
        expect(screen.queryByRole("checkbox", { name: "Gotenberg" })).toBeNull();
    });

    it("saves the choice with PUT and says that a redeploy applies it", async () => {
        const onChanged = vi.fn<() => void>();
        renderDialog({ onChanged });
        await waitFor(() => expect(isOn("Extra")).toBe(true));

        fireEvent.click(sidecarSwitch("Extra"));
        await waitFor(() => expect(isOn("Extra")).toBe(false));
        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0].url).toMatch(new RegExp(`/apps/${APP_ID}/sidecars$`));
        expect(puts[0].body).toEqual({ sidecars: { samba: true, extra: false } });
        expect(await screen.findByText("Saved. The choice takes effect at the next redeploy.")).toBeTruthy();
        expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it("saves, redeploys and closes", async () => {
        const onClose = vi.fn<() => void>();
        const onRedeploy = vi.fn<() => Promise<void>>(async () => undefined);
        renderDialog({ onClose, onRedeploy });
        await waitFor(() => expect(isOn("Samba")).toBe(true));

        fireEvent.click(screen.getByRole("button", { name: "Save & redeploy" }));

        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(puts).toHaveLength(1);
        expect(onRedeploy).toHaveBeenCalledTimes(1);
    });

    it("shows the reason of a refused choice", async () => {
        refusal = { message: "This app has no sidecar \"samba\"." };
        renderDialog();
        await waitFor(() => expect(isOn("Samba")).toBe(true));

        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        expect(await screen.findByText("This app has no sidecar \"samba\".")).toBeTruthy();
        expect(screen.queryByText("Saved. The choice takes effect at the next redeploy.")).toBeNull();
    });

    it("forgets the saved message when it closes, so it opens again clean", async () => {
        const onClose = vi.fn<() => void>();
        const { rerender } = renderDialog({ onClose });
        await waitFor(() => expect(isOn("Samba")).toBe(true));

        fireEvent.click(screen.getByRole("button", { name: "Save" }));
        expect(await screen.findByText("Saved. The choice takes effect at the next redeploy.")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
        expect(onClose).toHaveBeenCalledTimes(1);
        rerender(dialog(false, { onClose }));
        rerender(dialog(true, { onClose }));

        await waitFor(() => expect(isOn("Samba")).toBe(true));
        expect(screen.queryByText("Saved. The choice takes effect at the next redeploy.")).toBeNull();
    });
});
