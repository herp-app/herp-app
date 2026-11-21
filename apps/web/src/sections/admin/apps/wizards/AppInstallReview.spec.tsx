import type { IAppManifestSidecar, IAppReviewData } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "../../../../../test/util/test-utils";
import { queryClient } from "../../../../utils/queryClient";
import AppInstallReview from "./AppInstallReview";

/**
 * @file Spec of the sidecar part of the install review. The operator agrees to the sidecars of the
 * package here, so the review lists each of them with its image and whether it is required. When
 * the install wizard passes the choice of optional sidecars, the review also says which of them
 * run. The update wizard passes the stored choice the update keeps. Without a choice an optional
 * sidecar says its default. For an app herp does not run, the review lists no sidecars and only says
 * that they are not started. And of the permissions the app asks for the default user role: an
 * install lists them under a heading of their own, an update does not, since it grants none.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const GOTENBERG: IAppManifestSidecar = { name: "gotenberg", label: "Gotenberg", description: "Renders pdfs", image: "gotenberg/gotenberg:8.5.0" };
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", image: "dperson/samba:1.0", required: false };
const REVIEW = { configurations: [], migrations: [], permissions: [], sidecars: [GOTENBERG, SAMBA] } as unknown as IAppReviewData;

afterEach(() => {
    queryClient.clear();
});

const renderReview = (sidecarChoice?: Record<string, boolean>, managed?: boolean) => render(
    <QueryClientProvider client={queryClient}>
        <AppInstallReview data={REVIEW} sidecarChoice={sidecarChoice} managed={managed} />
    </QueryClientProvider>,
);

/** The table row of a sidecar, found by its label. */
const rowOf = (label: string): HTMLElement => screen.getByText(label).closest("tr") as HTMLElement;

describe("AppInstallReview sidecars", () => {
    it("lists each sidecar with its image and whether it is required", () => {
        renderReview();

        expect(screen.getByText("Following sidecars")).toBeTruthy();
        expect(within(rowOf("Gotenberg")).getByText("gotenberg/gotenberg:8.5.0")).toBeTruthy();
        expect(within(rowOf("Gotenberg")).getByText("Renders pdfs")).toBeTruthy();
        expect(within(rowOf("Gotenberg")).getByText("Required")).toBeTruthy();
        expect(within(rowOf("Samba")).getByText("Optional")).toBeTruthy();
        expect(within(rowOf("Samba")).getByText("Off by default")).toBeTruthy();
    });

    it("says which sidecars run when it gets the choice of the install", () => {
        renderReview({ samba: true });

        expect(within(rowOf("Gotenberg")).getByText("Runs")).toBeTruthy();
        expect(within(rowOf("Samba")).getByText("Runs")).toBeTruthy();
        expect(screen.queryByText("Off by default")).toBeNull();
    });

    it("says that an optional sidecar that was switched off does not run", () => {
        renderReview({ samba: false });

        expect(within(rowOf("Samba")).getByText("Does not run")).toBeTruthy();
    });

    it("lists no sidecars for an app herp does not run and says that they are not started", () => {
        renderReview(undefined, false);

        expect(screen.getByText("Following sidecars")).toBeTruthy();
        expect(screen.getByText("herp does not run this app, so it starts none of its sidecars.")).toBeTruthy();
        expect(screen.queryByText("Gotenberg")).toBeNull();
        expect(screen.queryByText("Off by default")).toBeNull();
    });
});

describe("AppInstallReview permissions for the default user role", () => {
    const USERS = { label: "Products", type: "allow", schema: "Content__masterdata", actions: ["all"] };
    const renderWith = (extra: Record<string, unknown>) => render(
        <QueryClientProvider client={queryClient}>
            <AppInstallReview data={{ configurations: [], migrations: [], permissions: [], userRolePermissions: [USERS], ...extra } as unknown as IAppReviewData} />
        </QueryClientProvider>,
    );

    it("lists what every user gets on an install", () => {
        renderWith({});

        expect(screen.getByText("Every user gets these permissions")).toBeTruthy();
        expect(screen.getByText("masterdata")).toBeTruthy();
        expect(screen.getByText("all")).toBeTruthy();
    });

    it("lists nothing on an update, which grants none", () => {
        renderWith({ version: "1.1.0", installedVersion: "1.0.0", migrations: [{ bundle: "masterdata", version: "1.1.0", label: "m", operations: [] }] });

        expect(screen.queryByText("Every user gets these permissions")).toBeNull();
    });
});
