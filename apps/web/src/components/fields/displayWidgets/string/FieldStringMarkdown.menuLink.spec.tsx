// @vitest-environment jsdom
import type { IMenu } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

/**
 * @file Specs of a `menuLink` shown as a button in the markdown renderer: a herp-ui Button with the
 * menu's icon that starts its workflow; full width where a host asks for it (the sidebar rail);
 * a locked workflow stays focusable and does not start.
 */

const start = vi.fn();
const trigger = { isWorkflowAction: true, visible: true, disabled: false, status: "idle", tooltip: "", start };

vi.mock("../../../../utils/useConfiguration", () => ({
    default: () => ({ data: { _hid: "Menu.6aad10cc92623434c3886bd2", label: "Create offer PDF", icon: "picture_as_pdf" } as unknown as IMenu }),
}));
vi.mock("../../../../app/tabs/useTabNavigate", () => ({ default: () => ({ go: vi.fn() }) }));
vi.mock("../../../menus/useWorkflowMenuTrigger", () => ({ default: () => trigger }));

const { MarkdownRenderer, MenuButtonFullWidthContext } = await import("./FieldStringMarkdown");

const BUTTON = "[Create offer PDF](herp-menu://Menu.6aad10cc92623434c3886bd2?style=button)";

afterEach(() => {
    cleanup();
    start.mockReset();
    trigger.disabled = false;
});

describe("menuLink as a button", () => {
    it("is a herp-ui button with the menu's icon that starts the workflow", () => {
        render(<MarkdownRenderer>{BUTTON}</MarkdownRenderer>);
        const button = screen.getByRole("button", { name: /Create offer PDF/ });
        expect(button.dataset.variant).toBe("outlined");
        expect(button.textContent).toContain("picture_as_pdf");
        act(() => button.click());
        expect(start).toHaveBeenCalledTimes(1);
    });

    it("takes the full width where the host asks for it", () => {
        render(<MenuButtonFullWidthContext.Provider value><MarkdownRenderer>{BUTTON}</MarkdownRenderer></MenuButtonFullWidthContext.Provider>);
        expect(screen.getByRole("button", { name: /Create offer PDF/ }).hasAttribute("data-full-width")).toBe(true);
    });

    it("stays focusable but does not start while the workflow is locked", () => {
        trigger.disabled = true;
        render(<MarkdownRenderer>{BUTTON}</MarkdownRenderer>);
        const button = screen.getByRole("button", { name: /Create offer PDF/ });
        expect(button.getAttribute("aria-disabled")).toBe("true");
        act(() => button.click());
        expect(start).not.toHaveBeenCalled();
    });
});
