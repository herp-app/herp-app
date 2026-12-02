import type { IMenu } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "../../../../test/util/test-utils";
import { menusAtom } from "../../../components/menus/MenuContext";
import { queryClient } from "../../../utils/queryClient";
import { getAdminMenu } from "../adminMenuItems";
import AdminOnboardingCard from "./AdminOnboardingCard";

/**
 * @file Spec of the tips on the admin dashboard: the tip about apps links to the marketplace, where
 * apps are added and installed, but only where herp can run apps itself.
 */

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const go = vi.fn();
vi.mock("../../../app/tabs/useTabNavigate", () => ({
    default: () => ({ go }),
}));

const SKIPPED_KEY = "herp.admin.onboarding.dismissed";

beforeEach(() => {
    go.mockClear();
    // The setup steps were skipped, so the card shows its tips.
    localStorage.setItem(SKIPPED_KEY, "1");
    for (const endpoint of ["/bundles", "/entities", "/forms", "/views", "/menus"]) {
        queryClient.setQueryData([endpoint], { data: [] });
    }
    getDefaultStore().set(menusAtom, [getAdminMenu("appMarketplace")] as Array<IMenu>);
    queryClient.setQueryData(["/apps/marketplace"], { data: [], length: 0, canInstall: true });
});

afterEach(() => {
    localStorage.removeItem(SKIPPED_KEY);
    queryClient.clear();
});

describe("AdminOnboardingCard", () => {
    it("links the tip about apps to the marketplace", () => {
        render(
            <QueryClientProvider client={queryClient}>
                <AdminOnboardingCard />
            </QueryClientProvider>,
        );

        fireEvent.click(screen.getByRole("button", { name: "Open the marketplace" }));
        expect(go).toHaveBeenCalledWith(getAdminMenu("appMarketplace"));
    });

    it("leaves the link out when herp cannot run apps itself", () => {
        queryClient.setQueryData(["/apps/marketplace"], { data: [], length: 0, canInstall: false });
        render(
            <QueryClientProvider client={queryClient}>
                <AdminOnboardingCard />
            </QueryClientProvider>,
        );

        expect(screen.getByText("What are apps?")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Open the marketplace" })).toBeNull();
    });
});
