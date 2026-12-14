import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import MenuQuickCreate from "./MenuQuickCreate";

/**
 * @file Spec of the target picker of the quick menu dialog. It groups the targets by their bundle
 * under the bundle label from the shared bundle list, read quietly like every reader of it. A
 * bundle the list does not hold shows its hid, targets without a bundle come last.
 */

const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const CRM_BUNDLE_HID = "Bundle.6179165c20b32aa362bfba12";
const UNKNOWN_BUNDLE_HID = "Bundle.6179165c20b32aa362bfba19";

const { CONFIG, READS } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    READS: [] as Array<{ path?: string; options?: { meta?: Record<string, unknown> } }>,
}));

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string, options?: { meta?: Record<string, unknown> }) => {
        READS.push({ path, options });
        return { data: path ? CONFIG[path] : undefined, isError: false };
    },
}));
vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
}));
// The label form and the parent picker are not under test.
vi.mock("../../../../components/forms/Form", () => ({ default: () => null }));
vi.mock("../../../../components/menus/MenuChooser", () => ({ default: () => null }));
vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

CONFIG["/bundles"] = [
    { _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" },
    // Without a label the name is shown.
    { _hid: CRM_BUNDLE_HID, type: "bundle", name: "crm", label: "" },
];
CONFIG["/forms"] = { data: [
    { _hid: "Form.6af000000000000000000601", label: "Order form", bundle: BUNDLE_HID },
    { _hid: "Form.6af000000000000000000602", label: "Customer form", bundle: CRM_BUNDLE_HID },
    { _hid: "Form.6af000000000000000000603", label: "Loose form", bundle: "" },
    { _hid: "Form.6af000000000000000000604", label: "Mystery form", bundle: UNKNOWN_BUNDLE_HID },
], length: 4 };
CONFIG["/menus"] = [];
CONFIG["/personas"] = [];

afterEach(() => {
    READS.length = 0;
});

function renderDialog() {
    render(<MenuQuickCreate open onClose={() => undefined} linkHid="" bundle="" targetEditable />);
}

/** Opens the target select and gives its group headings in order. */
async function groupHeaders(): Promise<string[]> {
    const [, targetSelect] = screen.getAllByRole("combobox");
    await act(async () => {
        fireEvent.pointerDown(targetSelect);
        fireEvent.mouseDown(targetSelect);
        fireEvent.pointerUp(targetSelect);
        fireEvent.mouseUp(targetSelect);
        fireEvent.click(targetSelect);
    });
    // Option groups are named by a heading; the action kind toggle is a group with an aria-label.
    return screen.getAllByRole("group")
        .map((group) => group.getAttribute("aria-labelledby"))
        .filter((headingId): headingId is string => !!headingId)
        .map((headingId) => document.getElementById(headingId)?.textContent ?? "");
}

describe("MenuQuickCreate target picker", () => {
    it("groups the targets by bundle label, an unknown bundle by its hid, the rest last", async () => {
        renderDialog();
        expect(await groupHeaders()).toEqual([UNKNOWN_BUNDLE_HID, "crm", "Order management", "Other"]);
    });

    it("reads the shared bundle list quietly", () => {
        renderDialog();
        const bundleReads = READS.filter((read) => read.path === "/bundles");
        expect(bundleReads.length).toBeGreaterThan(0);
        for (const read of bundleReads) expect(read.options?.meta?.quietStatuses).toEqual([403]);
    });
});
