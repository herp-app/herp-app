import type { IBundle, IEntity, IListResponse, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ViewSidebar from "./ViewSidebar";
import { ViewPreview } from "./ViewPreview";

/**
 * @file The view designer addresses content by the bundle NAME, while the view's entity keeps its
 * bundle as a hid. The sidebar's filter editors get the content type `Content__<name>__<entity>`
 * and never one with the bundle hid in it. An unknown bundle hid gives no type. The preview loads
 * `content/<name>/<entity>`, and it mounts no view while the bundle list is not there, so it never
 * loads under the hid first.
 */

const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";
const UNKNOWN_HID = "Bundle.6179165c20b32aa362bfba19";

const BUNDLES: IListResponse<IBundle> = {
    data: [{ _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" }],
    length: 1,
};

const { CONFIG } = vi.hoisted(() => ({ CONFIG: {} as Record<string, unknown> }));

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string) => {
        const data = path ? CONFIG[path] : undefined;
        return { data, status: data === undefined ? "loading" : "success", error: null };
    },
}));

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock("../_shared/DefaultFilterSetting", () => ({
    DefaultFilterSetting: ({ contentType }: { contentType: string | undefined }) => (
        <span data-testid="default-filter-type">{contentType ?? "(none)"}</span>
    ),
}));

vi.mock("./PredefinedFiltersSetting", () => ({
    PredefinedFiltersSetting: ({ contentType }: { contentType: string | undefined }) => (
        <span data-testid="predefined-filter-type">{contentType ?? "(none)"}</span>
    ),
}));

vi.mock("./ViewSettingsSidebar", () => ({ default: () => null }));
vi.mock("./viewSidebar/ViewMenuBlock", () => ({ ViewMenuBlock: () => null }));
vi.mock("./viewSidebar/ActionsList", () => ({ ActionsList: () => null }));
vi.mock("./viewSidebar/useViewMenu", () => ({
    useViewMenu: () => ({ allMenus: undefined, viewMenu: undefined, viewMenuHid: undefined }),
}));

vi.mock("../../../../components/views/ViewContext", () => ({
    ViewProvider: ({ requestPath, children }: { requestPath?: string; children: ReactNode }) => (
        <div data-testid="view-provider" data-request-path={requestPath}>{children}</div>
    ),
}));
vi.mock("../../../../components/views/View", () => ({ default: () => null }));
vi.mock("../../../../ui/section/ScopedSectionActions", () => ({
    ScopedSectionActions: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function entityOf(bundle: string): IEntity {
    return { _hid: "Entity.6179165c20b32aa362bfba21", type: "entity", bundle, name: "inquiry", label: "Inquiry", fields: {} };
}

function viewOf(bundle: string, viewType: IView["viewType"] = {}): IView {
    return {
        _hid: "View.6179165c20b32aa362bfba31",
        type: "view",
        bundle: ORDERMANAGEMENT_HID,
        name: "inquiries",
        label: "Inquiries",
        viewType,
        entity: entityOf(bundle),
    };
}

function renderSidebar(view: IView) {
    const noop = () => undefined;
    render(
        <ViewSidebar
            view={view}
            onChangeViewType={noop}
            onSettingsChange={noop}
            onActionsChange={noop}
            onDefaultFilterChange={noop}
            onPredefinedFiltersChange={noop}
            onDefaultSortChange={noop}
            onDefaultLimitChange={noop}
            onDefaultFieldDesignChange={noop}
            onViewTypeChange={noop}
            metadata={{}}
            onMetadataChange={noop}
        />,
    );
}

function filterTypes(): string[] {
    return [screen.getByTestId("default-filter-type").textContent ?? "", screen.getByTestId("predefined-filter-type").textContent ?? ""];
}

afterEach(() => {
    cleanup();
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
});

describe("ViewSidebar filter content type", () => {
    it("names the bundle in the content type of both filter editors", () => {
        CONFIG["/bundles"] = BUNDLES;
        renderSidebar(viewOf(ORDERMANAGEMENT_HID));

        expect(filterTypes()).toEqual(["Content__ordermanagement__inquiry", "Content__ordermanagement__inquiry"]);
    });

    it("gives no content type for a bundle hid the list does not hold", () => {
        CONFIG["/bundles"] = BUNDLES;
        renderSidebar(viewOf(UNKNOWN_HID));

        expect(filterTypes()).toEqual(["(none)", "(none)"]);
    });

    it("gives no content type while the bundle list loads", () => {
        renderSidebar(viewOf(ORDERMANAGEMENT_HID));

        expect(filterTypes()).toEqual(["(none)", "(none)"]);
    });
});

describe("ViewPreview request path", () => {
    const table: IView["viewType"] = { table: { columns: [] } };

    it("loads the records under the bundle name", () => {
        CONFIG["/bundles"] = BUNDLES;
        render(<ViewPreview view={viewOf(ORDERMANAGEMENT_HID, table)} />);

        expect(screen.getByTestId("view-provider").getAttribute("data-request-path")).toBe("content/ordermanagement/inquiry");
    });

    it("mounts no view while the bundle list loads", () => {
        render(<ViewPreview view={viewOf(ORDERMANAGEMENT_HID, table)} />);

        expect(screen.queryByTestId("view-provider")).toBeNull();
    });
});
