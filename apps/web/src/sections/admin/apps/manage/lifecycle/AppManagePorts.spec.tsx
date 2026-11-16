import type { IApp } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import AppManagePorts, { formatPort } from "./AppManagePorts";

/**
 * @file Spec of the ports dialog on the app page, with the real <Form>. It shows one entry per
 * port the app asks for. A save sends `PUT /apps/:id/ports` with the mappings and says that a
 * redeploy applies them. "Save & redeploy" also redeploys and closes. A refusal shows its reason.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The real modal portals into the app's modal root, which this spec does not mount.
vi.mock("../../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}>{children}</div>
        : null),
}));

const APP_ID = "App.6af985b88aca89115f880039";
const APP: IApp = {
    _hid: APP_ID, type: "app", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "files", label: "Files", host: "files", port: 6100, version: "1.0.0",
    installed: true, managed: true,
};
const SAVED_HINT = "Saved. A published port is bound when the container is created — redeploy to apply it.";

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });

const puts: Array<{ url: string; body: unknown }> = [];
let refusal: unknown;

beforeEach(() => {
    puts.length = 0;
    refusal = undefined;
    vi.spyOn(Axios, "get").mockImplementation((async () => respond({
        ingress: [{ port: 445, label: "File share" }, { port: 9000, protocol: "udp", label: "Metrics", required: false }],
        published: [{ container: 445, host: 1445, protocol: "tcp", bindAddress: "10.0.0.5" }],
    })) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "put").mockImplementation((async (url: string, body: unknown) => {
        puts.push({ url, body });
        if (refusal) {
            throw new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond(refusal, 400));
        }
        return respond({});
    }) as unknown as typeof Axios.put);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

type Handlers = { onClose?: () => void; onRedeploy?: () => Promise<void> };

const renderDialog = (handlers: Handlers = {}) => render(
    <QueryClientProvider client={queryClient}>
        <AppManagePorts
            app={APP}
            open
            onClose={handlers.onClose ?? (() => undefined)}
            onRedeploy={handlers.onRedeploy ?? (async () => undefined)}
        />
    </QueryClientProvider>,
);

describe("formatPort", () => {
    it("reads as host port to container port, with the bind address in front", () => {
        expect(formatPort({ container: 445, host: 1445, protocol: "tcp", bindAddress: "10.0.0.5" })).toBe("10.0.0.5:1445 → 445/tcp");
        expect(formatPort({ container: 9000, host: 9000 })).toBe("9000 → 9000/tcp");
    });
});

describe("AppManagePorts", () => {
    it("shows one entry per port the app asks for", async () => {
        renderDialog();

        expect(await screen.findByText("File share — 445/tcp")).toBeTruthy();
        expect(screen.getByText("Metrics — 9000/udp")).toBeTruthy();
    });

    it("saves the mappings with PUT and says that a redeploy applies them", async () => {
        const onClose = vi.fn<() => void>();
        const onRedeploy = vi.fn<() => Promise<void>>(async () => undefined);
        renderDialog({ onClose, onRedeploy });
        await screen.findByText("File share — 445/tcp");

        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0].url).toMatch(new RegExp(`/apps/${APP_ID}/ports$`));
        expect(puts[0].body).toEqual({ ports: [{ container: 445, host: 1445, protocol: "tcp", bindAddress: "10.0.0.5" }] });
        expect(await screen.findByText(SAVED_HINT)).toBeTruthy();
        expect(onRedeploy).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("saves, redeploys and closes", async () => {
        const onClose = vi.fn<() => void>();
        const onRedeploy = vi.fn<() => Promise<void>>(async () => undefined);
        renderDialog({ onClose, onRedeploy });
        await screen.findByText("File share — 445/tcp");

        fireEvent.click(screen.getByRole("button", { name: "Save & redeploy" }));

        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
        expect(puts).toHaveLength(1);
        expect(onRedeploy).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(SAVED_HINT)).toBeNull();
    });

    it("shows the reason of a refused mapping and does not redeploy", async () => {
        refusal = { message: "Host port 1445 is taken." };
        const onRedeploy = vi.fn<() => Promise<void>>(async () => undefined);
        renderDialog({ onRedeploy });
        await screen.findByText("File share — 445/tcp");

        fireEvent.click(screen.getByRole("button", { name: "Save & redeploy" }));

        expect(await screen.findByText("Host port 1445 is taken.")).toBeTruthy();
        expect(screen.queryByText(SAVED_HINT)).toBeNull();
        expect(onRedeploy).not.toHaveBeenCalled();
    });
});
