import type { ISecretStoreStatus } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "../../../../test/util/test-utils";
import { queryClient } from "../../../utils/queryClient";
import SystemSecretsCard from "./SystemSecretsCard";

/**
 * @file Render tests of the secret store card: the state texts, and the recovery kit an
 * administrator downloads and confirms once, after which the card stops offering it.
 */

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const READY: ISecretStoreStatus = { state: "ready", keyringCreatedAt: "2026-11-04T08:00:00.000Z", recoveryKit: true };

function respond(data: unknown): AxiosResponse<unknown> {
    const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
    return { data, status: 200, statusText: "", headers: {}, config };
}

let status: ISecretStoreStatus;
let posts: Array<string>;

beforeEach(() => {
    posts = [];
    vi.spyOn(Axios, "get").mockImplementation((async () => respond(status)) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation((async (url: string) => {
        posts.push(url);
        if (url.endsWith("/recovery-kit/confirm")) {
            status = { ...status, recoveryConfirmedAt: "2026-11-04T09:00:00.000Z" };
            return respond(status);
        }
        return respond({ kit: "{\"format\":\"herp-secrets-keyring\"}" });
    }) as unknown as typeof Axios.post);
    vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:kit", revokeObjectURL: () => undefined });
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const renderCard = () => render(<QueryClientProvider client={queryClient}><SystemSecretsCard /></QueryClientProvider>);

describe("SystemSecretsCard", () => {
    it("says what to do while no keyring path is configured", async () => {
        status = { state: "unconfigured", recoveryKit: true };
        renderCard();
        expect(await screen.findByText("Not configured")).toBeTruthy();
        expect(screen.getByText(/secrets.keyPath is not set/)).toBeTruthy();
        expect(screen.queryByText("Download recovery kit")).toBeNull();
    });

    it("offers the recovery kit until it is confirmed, then stops offering it", async () => {
        status = READY;
        renderCard();
        fireEvent.click(await screen.findByText("Download recovery kit"));
        await waitFor(() => expect(posts).toEqual(["/api/system/secrets/recovery-kit"]));

        fireEvent.click(screen.getByText("Confirm kept safe"));
        await act(async () => { fireEvent.click(await screen.findByText("Confirm")); });
        await waitFor(() => expect(screen.queryByText("Download recovery kit")).toBeNull());
        expect(posts).toContain("/api/system/secrets/recovery-kit/confirm");
        expect(screen.getByText(/Recovery kit kept safe since/)).toBeTruthy();
    });

    it("shows a lost keyring as an error", async () => {
        status = { state: "key-missing", recoveryKit: true };
        renderCard();
        expect(await screen.findByText("Keyring missing")).toBeTruthy();
        expect(screen.getByText(/cannot be read/)).toBeTruthy();
    });
});
