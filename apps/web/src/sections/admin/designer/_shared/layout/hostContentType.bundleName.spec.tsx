import type { IBundle, IDisplay, IEntity, IListResponse, ILayoutRegion, ISchema, IView } from "herp-types";
import type { ReactNode } from "react";
import type { PlacedField } from "./placedField";
import type { useElementPlacerStateOptional } from "./ElementPlacer";
import type { ILayoutDesignerContextState } from "../../layouts/LayoutDesignerContext";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LayoutEntityProvider } from "./LayoutEntityContext";
import { PlacementSettings } from "./PlacementSettings";
import { PlacementVisibilitySection } from "./PlacementVisibilitySection";
import { ViewElementSettings } from "./ViewElementSettings";
import { DisplayElementSettings } from "./DisplayElementSettings";
import { VisibilityGroupsPanel } from "../../layouts/VisibilityGroupsPanel";
import LayoutDesignerElementSettings from "../../layouts/LayoutDesignerElementSettings";
import { LayoutStateContext } from "../../layouts/LayoutDesignerContext";

/**
 * @file The layout designers build the content type of the host entity, of a placed view and of a
 * placed display from the bundle NAME (`Content__<name>__<entity>`), while configs keep the bundle
 * as a hid. A type with the bundle hid in it is never built. An unknown bundle hid and a bundle
 * list that is not there yet give no type. The filter editors then stay hidden, and the content
 * picker of a placed display falls back to any content. A fixed type of the host (a dashboard)
 * still wins.
 */

const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";
const UNKNOWN_HID = "Bundle.6179165c20b32aa362bfba19";
const ENTITY_HID = "Entity.6179165c20b32aa362bfba21";
const VIEW_HID = "View.6179165c20b32aa362bfba31";
const DISPLAY_HID = "Display.6179165c20b32aa362bfba41";
const INQUIRY_TYPE = "Content__ordermanagement__inquiry";

const BUNDLES: IListResponse<IBundle> = {
    data: [{ _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" }],
    length: 1,
};

type Placer = NonNullable<ReturnType<typeof useElementPlacerStateOptional>>;

const { CONFIG, PLACER } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    PLACER: { current: null as Placer | null },
}));

vi.mock("../../../../../utils/useConfiguration", () => ({
    default: (path?: string) => {
        const data = path ? CONFIG[path] : undefined;
        return { data, status: data === undefined ? "loading" : "success", error: null };
    },
}));

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock("../DefaultFilterSetting", () => ({
    DefaultFilterSetting: ({ contentType }: { contentType: string | undefined }) => (
        <span data-testid="filter-type">{contentType ?? "(none)"}</span>
    ),
}));

/** The reference types of a form's fields, so a test can read the content type a picker narrows to. */
function referenceTypes(schema: ISchema): string {
    return Object.values(schema)
        .map((field) => field.reference)
        .map((reference) => (reference && typeof reference === "object" && "type" in reference ? String(reference.type) : ""))
        .filter(Boolean)
        .join(",");
}

vi.mock("../../../../../components/forms/Form", () => ({
    default: ({ hid, schema }: { hid: string; schema: ISchema }) => (
        <span data-testid={`form-${hid}`}>{referenceTypes(schema)}</span>
    ),
}));

vi.mock("../../../../../app/dataContext/ConfigContext", () => ({
    ConfigContext: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("../../displays/DisplayChooser", () => ({ default: () => null }));
vi.mock("./standaloneElements", () => ({ renderStandaloneSettings: () => null }));

vi.mock("./ElementPlacer", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./ElementPlacer")>()),
    useElementPlacer: () => PLACER.current,
    useElementPlacerStateOptional: () => PLACER.current,
}));

function entityOf(bundle: string): IEntity {
    return { _hid: ENTITY_HID, type: "entity", bundle, name: "inquiry", label: "Inquiry", fields: {} };
}

const PLACEMENT: PlacedField = { id: "p1", element: { message: { severity: "info", body: "Hello" } } };

/** A placer that holds one placement and one named visibility group. */
function placerOf(): Placer {
    return {
        state: { elements: [PLACEMENT], slotAssignments: {}, visibilityGroups: [{ name: "shared", filter: "", members: [] }] },
        dispatch: vi.fn(),
        slotIds: [],
        canUndo: false,
        canRedo: false,
    };
}

/** Sets up the config answers: the host entity with the given bundle, and the bundle list if loaded. */
function givenEntity(bundle: string, { bundlesLoaded = true }: { bundlesLoaded?: boolean } = {}) {
    if (bundlesLoaded) CONFIG["/bundles"] = BUNDLES;
    CONFIG[`/entities/${ENTITY_HID}`] = entityOf(bundle);
    PLACER.current = placerOf();
}

function filterType(): string | undefined {
    return screen.queryByTestId("filter-type")?.textContent ?? undefined;
}

afterEach(() => {
    cleanup();
    PLACER.current = null;
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
});

/** The host-entity sites: each shows its filter editor only with a content type. */
const HOST_SITES: Array<{ name: string; renderSite: () => void }> = [
    {
        name: "PlacementSettings",
        renderSite: () => render(<PlacementSettings placementId="p1" entityHid={ENTITY_HID} />),
    },
    {
        name: "PlacementVisibilitySection",
        renderSite: () => render(
            <LayoutEntityProvider value={{ entityHid: ENTITY_HID }}>
                <PlacementVisibilitySection placementId="p1" />
            </LayoutEntityProvider>,
        ),
    },
    {
        name: "VisibilityGroupsPanel",
        renderSite: () => {
            render(
                <LayoutEntityProvider value={{ entityHid: ENTITY_HID }}>
                    <VisibilityGroupsPanel />
                </LayoutEntityProvider>,
            );
            // The filter editor of a group shows once the group is open.
            const groupRow = screen.getByText("shared").parentElement;
            const expand = groupRow?.querySelector("button");
            if (expand) fireEvent.click(expand);
        },
    },
    {
        name: "LayoutDesignerElementSettings (node visibility)",
        renderSite: () => {
            const root: ILayoutRegion = { id: "root", layout: "stack", elements: [{ region: { id: "r1", layout: "stack", elements: [] } }] };
            const state: ILayoutDesignerContextState = {
                root, name: "", label: "", bundle: "", canUndo: false, canRedo: false,
                selectedPath: ["root", "elements", 0, "region"],
            };
            render(
                <LayoutEntityProvider value={{ entityHid: ENTITY_HID }}>
                    <LayoutStateContext.Provider value={state}>
                        <LayoutDesignerElementSettings />
                    </LayoutStateContext.Provider>
                </LayoutEntityProvider>,
            );
        },
    },
];

describe.each(HOST_SITES)("$name host content type", ({ renderSite }) => {
    it("names the bundle in the content type of the filter editor", () => {
        givenEntity(ORDERMANAGEMENT_HID);
        renderSite();

        expect(filterType()).toBe(INQUIRY_TYPE);
    });

    it("shows no filter editor for a bundle hid the list does not hold", () => {
        givenEntity(UNKNOWN_HID);
        renderSite();

        expect(filterType()).toBeUndefined();
    });

    it("shows no filter editor while the bundle list loads", () => {
        givenEntity(ORDERMANAGEMENT_HID, { bundlesLoaded: false });
        renderSite();

        expect(filterType()).toBeUndefined();
    });
});

describe("PlacementVisibilitySection with a fixed host type", () => {
    it("uses the fixed type of an entity-less host and needs no bundle list", () => {
        PLACER.current = placerOf();
        render(
            <LayoutEntityProvider value={{ contentType: "Content__system__users" }}>
                <PlacementVisibilitySection placementId="p1" />
            </LayoutEntityProvider>,
        );

        expect(filterType()).toBe("Content__system__users");
    });
});

describe("ViewElementSettings default filter type", () => {
    function givenView(bundle: string, { bundlesLoaded = true }: { bundlesLoaded?: boolean } = {}) {
        if (bundlesLoaded) CONFIG["/bundles"] = BUNDLES;
        const view: IView = {
            _hid: VIEW_HID, type: "view", bundle: ORDERMANAGEMENT_HID, name: "inquiries", label: "Inquiries",
            viewType: {}, entity: entityOf(bundle),
        };
        CONFIG[`/views/${VIEW_HID}`] = view;
        render(<ViewElementSettings value={{ viewReference: VIEW_HID }} onChange={vi.fn()} />);
    }

    it("names the bundle of the placed view's entity", () => {
        givenView(ORDERMANAGEMENT_HID);

        expect(filterType()).toBe(INQUIRY_TYPE);
    });

    it("gives no type for a bundle hid the list does not hold", () => {
        givenView(UNKNOWN_HID);

        expect(filterType()).toBe("(none)");
    });

    it("gives no type while the bundle list loads", () => {
        givenView(ORDERMANAGEMENT_HID, { bundlesLoaded: false });

        expect(filterType()).toBe("(none)");
    });
});

describe("DisplayElementSettings content picker type", () => {
    function givenDisplay(bundle: string, { bundlesLoaded = true }: { bundlesLoaded?: boolean } = {}) {
        if (bundlesLoaded) CONFIG["/bundles"] = BUNDLES;
        const display: IDisplay = {
            _hid: DISPLAY_HID, type: "display", bundle: ORDERMANAGEMENT_HID, name: "inquiry", label: "Inquiry",
            entity: entityOf(bundle),
        };
        CONFIG[`/displays/${DISPLAY_HID}`] = display;
        render(<DisplayElementSettings value={{ displayReference: DISPLAY_HID, contentId: "" }} onChange={vi.fn()} />);
    }

    function pickerType(): string {
        return screen.getByTestId("form-displayElementSettings").textContent ?? "";
    }

    it("narrows the picker to the content type with the bundle name", () => {
        givenDisplay(ORDERMANAGEMENT_HID);

        expect(pickerType()).toBe(INQUIRY_TYPE);
    });

    it("falls back to any content for a bundle hid the list does not hold", () => {
        givenDisplay(UNKNOWN_HID);

        expect(pickerType()).toBe("Content");
    });

    it("falls back to any content while the bundle list loads", () => {
        givenDisplay(ORDERMANAGEMENT_HID, { bundlesLoaded: false });

        expect(pickerType()).toBe("Content");
    });
});
