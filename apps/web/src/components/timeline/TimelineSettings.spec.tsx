import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the timeline settings: the cog button carries its name and opens a panel with the
 * reading order field.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
    getTranslations: () => ({}),
    reportMissingTranslationKey: () => undefined,
}));
// The settings form is not under test, only the button and the panel it opens.
vi.mock("../forms/Form", () => ({ default: () => <span>Order field</span> }));

const { default: TimelineSettings } = await import("./TimelineSettings");

describe("TimelineSettings", () => {
    it("opens a panel with the reading order from the cog button", async () => {
        render(
            <QueryClientProvider client={new QueryClient()}>
                <Provider store={createStore()}>
                    <TimelineSettings />
                </Provider>
            </QueryClientProvider>,
        );
        expect(screen.queryByText("Order field")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Timeline settings" }));
        expect(await screen.findByRole("dialog", { name: "Timeline settings" })).toBeDefined();
        expect(screen.getByText("Order field")).toBeDefined();
    });
});
