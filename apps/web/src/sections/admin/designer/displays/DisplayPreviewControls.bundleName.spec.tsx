import type { IBundle, IEntity, IListResponse } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DisplayPreviewProvider } from "./DisplayPreviewContext";
import { DisplayPreviewControls } from "./DisplayPreviewControls";

/**
 * @file The content picker of the display designer preview lists the records of the display's
 * entity under the bundle NAME (`/content/<name>/<entity>`), while the entity keeps its bundle as
 * a hid. While the bundle list is not there it asks for nothing, so it never loads under the hid.
 */

const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";

const BUNDLES: IListResponse<IBundle> = {
    data: [{ _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" }],
    length: 1,
};

const ENTITY: IEntity = {
    _hid: "Entity.6179165c20b32aa362bfba21",
    type: "entity",
    bundle: ORDERMANAGEMENT_HID,
    name: "inquiry",
    label: "Inquiry",
    fields: {},
};

const { CONFIG, contentPaths } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    contentPaths: [] as Array<string | undefined>,
}));

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string) => {
        const data = path ? CONFIG[path] : undefined;
        return { data, status: data === undefined ? "loading" : "success", error: null };
    },
}));

vi.mock("../../../../utils/useContent", () => ({
    default: (path?: string) => {
        contentPaths.push(path);
        return { data: undefined, isFetching: false };
    },
}));

vi.mock("../../../../utils/useContentById", () => ({
    default: () => ({ data: undefined }),
}));

vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
}));

function openPicker() {
    render(
        <DisplayPreviewProvider>
            <DisplayPreviewControls entity={ENTITY} />
        </DisplayPreviewProvider>,
    );
    fireEvent.click(screen.getByText("Pick content…"));
}

afterEach(() => {
    cleanup();
    contentPaths.length = 0;
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
});

describe("DisplayPreviewControls content picker", () => {
    it("lists the records under the bundle name", () => {
        CONFIG["/bundles"] = BUNDLES;
        openPicker();

        expect(contentPaths[contentPaths.length - 1]).toBe("/content/ordermanagement/inquiry");
        expect(screen.getByText("No content for ordermanagement/inquiry yet.")).toBeTruthy();
    });

    it("asks for no records while the bundle list loads", () => {
        openPicker();

        expect(contentPaths.length).toBeGreaterThan(0);
        expect(contentPaths.every((path) => path === undefined)).toBe(true);
    });
});
