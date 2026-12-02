import type { IApp, IMarketplaceEntry } from "herp-types";
import type { ReactNode } from "react";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../test/util/test-utils";
import { userAtom } from "../../../../components/user/UserContext";
import { queryClient } from "../../../../utils/queryClient";
import AppMarketplace from "./AppMarketplace";

/**
 * @file Spec of the marketplace. Its own page shows every app of the catalog with its icon, title
 * and description in the user's language, marks the installed ones, and ends with a dashed card
 * that adds an app by hand from its image. Install on a new app adds it from its image and opens
 * the install wizard as soon as the app has registered. Install on an app that was added but not
 * installed opens the wizard at once. A marketplace that does not answer shows the reason. Above
 * the app list the marketplace recommends only the apps that are not installed, with their
 * description, and is left out when every app is installed or herp.app does not answer. Where
 * herp cannot run apps itself (no container runtime), the page shows the apps without install and
 * says why, and the recommendations are left out.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (open
        ? <div role="dialog" aria-label={label}>{children}</div>
        : null),
}));

// The dialog of a manual add has the real <Form>; here it only shows that it opens.
vi.mock("./AppAddManagedDialog", () => ({
    default: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Add app manually">Manual add</div> : null),
}));

// The wizard has its own spec. Here it only shows that it was opened for the right app.
vi.mock("../wizards/AppInstallWizard", () => ({
    default: ({ appId, autoOpen }: { appId: string; autoOpen?: boolean }) => (autoOpen ? <div>Wizard for {appId}</div> : null),
}));

const NEW_APP_ID = "App.6af000000000000000000001";
const ADDED_APP_ID = "App.6af000000000000000000002";

const ENTRIES: Array<IMarketplaceEntry> = [
    {
        id: "masterdata",
        title: { en: "Masterdata", de: "Stammdaten" },
        description: { en: "Customers and products.", de: "Kunden und Produkte." },
        icon: "https://herp.app/marketplace/icons/masterdata.svg",
        image: "herpapp/masterdata:latest",
        appId: "App.6af000000000000000000009",
        installed: true,
    },
    {
        id: "email",
        title: { en: "E-Mail" },
        description: { en: "Mailboxes in herp." },
        icon: "https://herp.app/marketplace/icons/email.svg",
        image: "herpapp/email:latest",
    },
    {
        id: "pdf",
        title: { en: "PDF documents", de: "PDF-Dokumente" },
        description: { en: "Renders PDFs.", de: "Erzeugt PDFs." },
        icon: "https://herp.app/marketplace/icons/pdf.svg",
        image: "herpapp/pdf:latest",
        appId: ADDED_APP_ID,
        installed: false,
    },
];

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown): AxiosResponse<unknown> => ({ data, status: 200, statusText: "", headers: {}, config });

let marketplace: () => Promise<AxiosResponse<unknown>>;
const posts: Array<{ url: string; body: unknown }> = [];

beforeEach(() => {
    posts.length = 0;
    marketplace = async () => respond({ data: ENTRIES, length: ENTRIES.length, canInstall: true });
    const store = getDefaultStore();
    store.set(userAtom, { ...store.get(userAtom), language: "de" });
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) => {
        if (url.endsWith("/apps/marketplace")) {
            return marketplace();
        }
        if (url.endsWith("/apps/managed/P1/status")) {
            return respond({ id: "P1", alias: "email", steps: [], logs: ["pulled"], overall: "registered", appId: NEW_APP_ID });
        }
        if (url.endsWith(`/apps/${NEW_APP_ID}`) || url.endsWith(`/apps/${ADDED_APP_ID}`)) {
            const id = url.split("/").pop() ?? "";
            const app: IApp = { _hid: id, type: "app", bundle: "Bundle.1", name: "x", label: "X", host: "x", port: 1, version: "1.0.0", installed: false };
            return respond(app);
        }
        return respond({});
    }) as unknown as typeof Axios.get);
    vi.spyOn(Axios, "post").mockImplementation((async (url: string, body?: unknown) => {
        posts.push({ url, body });
        return respond({ provisioningId: "P1", alias: "email" });
    }) as unknown as typeof Axios.post);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderMarketplace = (onChanged?: () => void, variant: "full" | "recommendations" = "full") => render(
    <QueryClientProvider client={queryClient}>
        <AppMarketplace onChanged={onChanged} variant={variant} />
    </QueryClientProvider>,
);

describe("AppMarketplace", () => {
    it("shows every app with its icon, title and description in the user's language, English as fallback", async () => {
        renderMarketplace();

        expect(await screen.findByText("Stammdaten")).toBeTruthy();
        expect(screen.getByText("Kunden und Produkte.")).toBeTruthy();
        expect(screen.getByText("E-Mail")).toBeTruthy();
        expect(screen.getByText("Mailboxes in herp.")).toBeTruthy();
        const icons = Array.from(document.querySelectorAll("img")).map((image) => image.getAttribute("src"));
        expect(icons).toContain("https://herp.app/marketplace/icons/email.svg");
    });

    it("marks an installed app and offers no install for it", async () => {
        renderMarketplace();

        await screen.findByText("Stammdaten");
        expect(screen.getByText("Installed")).toBeTruthy();
        expect(screen.getAllByRole("button", { name: "Install" })).toHaveLength(2);
    });

    it("adds a new app from its image and opens the install wizard once it has registered", async () => {
        const changed = vi.fn();
        renderMarketplace(changed);

        await screen.findByText("E-Mail");
        fireEvent.click(screen.getAllByRole("button", { name: "Install" })[0]);

        await waitFor(() => expect(posts).toEqual([{ url: expect.stringMatching(/\/apps\/managed$/), body: { image: "herpapp/email:latest" } }]));
        expect(await screen.findByText(`Wizard for ${NEW_APP_ID}`)).toBeTruthy();
        expect(changed).toHaveBeenCalled();
    });

    it("opens the install wizard at once for an app that was added but not installed", async () => {
        renderMarketplace();

        await screen.findByText("PDF-Dokumente");
        fireEvent.click(screen.getAllByRole("button", { name: "Install" })[1]);

        expect(await screen.findByText(`Wizard for ${ADDED_APP_ID}`)).toBeTruthy();
        expect(posts).toEqual([]);
    });

    it("shows the reason when the marketplace does not answer", async () => {
        marketplace = async () => {
            throw Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status: 503, data: { message: "The marketplace is not reachable: offline" } } });
        };
        renderMarketplace();

        expect(await screen.findByText("The marketplace is not reachable: offline")).toBeTruthy();
    });
    it("ends with a dashed card that adds an app by hand from its image", async () => {
        renderMarketplace();

        await screen.findByText("Stammdaten");
        fireEvent.click(screen.getByRole("button", { name: /Add app manually/ }));
        expect(screen.getByRole("dialog", { name: "Add app manually" })).toBeTruthy();
    });

    it("recommends only the apps that are not installed above the app list, without a manual card", async () => {
        renderMarketplace(undefined, "recommendations");

        expect(await screen.findByText("E-Mail")).toBeTruthy();
        expect(screen.getByText("Mailboxes in herp.")).toBeTruthy();
        expect(screen.getByText("PDF-Dokumente")).toBeTruthy();
        expect(screen.getByText("Erzeugt PDFs.")).toBeTruthy();
        expect(screen.queryByText("Stammdaten")).toBeNull();
        expect(screen.queryByText("Installed")).toBeNull();
        expect(screen.queryByRole("button", { name: /Add app manually/ })).toBeNull();
        expect(screen.getAllByRole("button", { name: "Install" })).toHaveLength(2);
    });

    it("leaves the recommendations out when every app is installed", async () => {
        const all = ENTRIES.map((entry) => ({ ...entry, appId: "App.6af000000000000000000009", installed: true }));
        marketplace = async () => respond({ data: all, length: all.length, canInstall: true });
        const { container } = renderMarketplace(undefined, "recommendations");

        await waitFor(() => expect(queryClient.getQueryData(["/apps/marketplace"])).toBeTruthy());
        expect(container.textContent).toBe("");
    });

    it("leaves the recommendations out when the marketplace does not answer", async () => {
        marketplace = async () => {
            throw Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status: 503, data: { message: "offline" } } });
        };
        const { container } = renderMarketplace(undefined, "recommendations");

        await waitFor(() => expect(queryClient.getQueryState(["/apps/marketplace"])?.status).toBe("error"));
        expect(container.textContent).toBe("");
    });
    it("shows the apps without install and says why when herp cannot run apps itself", async () => {
        marketplace = async () => respond({ data: ENTRIES, length: ENTRIES.length, canInstall: false });
        renderMarketplace();

        expect(await screen.findByText("Stammdaten")).toBeTruthy();
        expect(screen.getByText(/cannot run apps itself/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
        expect((screen.getByRole("button", { name: /Add app manually/ }) as HTMLButtonElement).disabled).toBe(true);
    });

    it("leaves the recommendations out when herp cannot run apps itself", async () => {
        marketplace = async () => respond({ data: ENTRIES, length: ENTRIES.length, canInstall: false });
        const { container } = renderMarketplace(undefined, "recommendations");

        await waitFor(() => expect(queryClient.getQueryData(["/apps/marketplace"])).toBeTruthy());
        expect(container.textContent).toBe("");
    });
});
