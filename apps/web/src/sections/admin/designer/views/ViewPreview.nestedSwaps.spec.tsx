import type { IBundle, IDisplay, IListResponse, IMenu, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ViewPreview } from "./ViewPreview";

/**
 * @file Tests the preview of the view designer for a view type that keeps its menus and displays
 * below the top level, inside a list or an object. The planned calendar does this with its sources.
 * No view type of today has such a reference. So the tests add a view type "calendar" to the
 * registry, with the marks a developer would write. The preview itself is not changed for it.
 */

const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const MENU_A_HID = "Menu.6179165c20b32aa362bfba41";
const MENU_B_HID = "Menu.6179165c20b32aa362bfba42";
const MENU_CREATE_HID = "Menu.6179165c20b32aa362bfba43";
const MENU_GONE_HID = "Menu.6179165c20b32aa362bfba49";
const DISPLAY_A_HID = "Display.6179165c20b32aa362bfba51";
const DISPLAY_B_HID = "Display.6179165c20b32aa362bfba52";
const DISPLAY_LANE_HID = "Display.6179165c20b32aa362bfba53";
const FORM_HID = "Form.6179165c20b32aa362bfba61";

/** A view as the designer holds it. A picked action or display is still a hid string. */
type DraftView = Omit<IView, "viewType" | "actions" | "entity"> & {
    viewType: Record<string, unknown>;
    actions?: unknown[];
    entity?: IView["entity"];
};

const BUNDLES: IListResponse<IBundle> = {
    data: [{ _hid: BUNDLE_HID, type: "bundle", name: "manufacturing", label: "Manufacturing" }],
    length: 1,
};

function menuOf(hid: string, name: string): IMenu {
    return { _hid: hid, type: "menu", name, label: name, action: { link: `/${name}` } } as unknown as IMenu;
}

function displayOf(hid: string, name: string): IDisplay {
    return { _hid: hid, type: "display", name, label: name, layouts: [] } as unknown as IDisplay;
}

const MENU_A = menuOf(MENU_A_HID, "open");
const MENU_B = menuOf(MENU_B_HID, "archive");
const MENU_CREATE = menuOf(MENU_CREATE_HID, "createJob");
const DISPLAY_A = displayOf(DISPLAY_A_HID, "jobEntry");
const DISPLAY_B = displayOf(DISPLAY_B_HID, "holidayEntry");
const DISPLAY_LANE = displayOf(DISPLAY_LANE_HID, "machineLane");

const { CONFIG, SEEN } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    // `views` has the view of every render of the runtime view, `view` is the last one.
    SEEN: { paths: [] as string[], view: undefined as unknown, views: [] as unknown[], configuration: undefined as unknown },
}));

// Adds the calendar to the registry before the preview reads it.
vi.mock("./viewTypeDesigner", async (importOriginal) => {
    const original = await importOriginal<typeof import("./viewTypeDesigner")>();
    const designers = original.VIEW_TYPE_DESIGNERS as unknown as Record<string, unknown>;
    const keys = original.VIEW_TYPE_DESIGNER_KEYS as unknown as string[];
    designers.calendar = {
        label: "Calendar",
        description: "Entries of some entities on the days of a week.",
        Schematic: () => null,
        actionLists: [],
        normalize: (config: unknown) => config,
        references: [
            { path: "sources[].entity", refType: "entity" },
            { path: "sources[].display", refType: "display", swapInPreview: true },
            { path: "sources[].createAction", refType: "menu", swapInPreview: true },
            { path: "sources[].editForm", refType: "form" },
            { path: "sources[].itemActions[]", refType: "menu", swapInPreview: true },
            { path: "resource.lanes.display", refType: "display", swapInPreview: true },
            { path: "legendDisplays[]", refType: "display", swapInPreview: true },
        ],
    };
    keys.push("calendar");
    return { ...original };
});

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string) => {
        if (path && !SEEN.paths.includes(path)) SEEN.paths.push(path);
        const data = path ? CONFIG[path] : undefined;
        return { data, status: data === undefined ? "loading" : "success", error: null };
    },
}));

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock("../../../../components/views/ViewContext", () => ({
    ViewProvider: ({ configuration, children }: { configuration: unknown; children: ReactNode }) => {
        SEEN.configuration = configuration;
        return <div data-testid="view-provider">{children}</div>;
    },
}));

vi.mock("../../../../components/views/View", () => ({
    default: ({ view }: { view: unknown }) => {
        SEEN.view = view;
        SEEN.views.push(view);
        return <div data-testid="runtime-view" />;
    },
}));

vi.mock("../../../../ui/section/ScopedSectionActions", () => ({
    ScopedSectionActions: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function draftOf(viewType: Record<string, unknown>, extra: Partial<DraftView> = {}): DraftView {
    return {
        _hid: "View.6179165c20b32aa362bfba31",
        type: "view",
        bundle: BUNDLE_HID,
        name: "jobs",
        label: "Jobs",
        viewType,
        entity: { _hid: "Entity.6179165c20b32aa362bfba21", type: "entity", bundle: BUNDLE_HID, name: "job", label: "Job", fields: {} },
        ...extra,
    };
}

/** Renders the preview and gives back the view that the runtime view received. */
function previewOf(draft: DraftView): Record<string, unknown> | undefined {
    render(<ViewPreview view={draft as unknown as IView} />);
    return SEEN.view as Record<string, unknown> | undefined;
}

/** The part of the received view that belongs to one view type. */
function typePart(view: Record<string, unknown> | undefined, key: string): Record<string, unknown> | undefined {
    const viewType = view?.viewType as Record<string, Record<string, unknown>> | undefined;
    return viewType?.[key];
}

function displayRequests(): string[] {
    return SEEN.paths.filter((path) => path.startsWith("/displays")).sort();
}

beforeEach(() => {
    CONFIG["/bundles"] = BUNDLES;
    CONFIG["/menus"] = [MENU_A, MENU_B, MENU_CREATE];
    CONFIG[`/displays/${DISPLAY_A_HID}`] = DISPLAY_A;
    CONFIG[`/displays/${DISPLAY_B_HID}`] = DISPLAY_B;
    CONFIG[`/displays/${DISPLAY_LANE_HID}`] = DISPLAY_LANE;
});

afterEach(() => {
    cleanup();
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
    SEEN.paths.length = 0;
    SEEN.view = undefined;
    SEEN.views.length = 0;
    SEEN.configuration = undefined;
});

describe("ViewPreview of a view type with displays inside a list", () => {
    it("mounts the runtime view for the added view type", () => {
        previewOf(draftOf({ calendar: { sources: [] } }));

        expect(screen.getByTestId("runtime-view")).toBeTruthy();
    });

    it("swaps the display hid of every source for the loaded display", () => {
        const seen = previewOf(draftOf({
            calendar: {
                sources: [
                    { key: "jobs", display: DISPLAY_A_HID, defaultDuration: 30 },
                    { key: "holidays", display: DISPLAY_B_HID },
                ],
                defaultMode: "week",
            },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [
                { key: "jobs", display: DISPLAY_A, defaultDuration: 30 },
                { key: "holidays", display: DISPLAY_B },
            ],
            defaultMode: "week",
        });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_A_HID}`, `/displays/${DISPLAY_B_HID}`]);
    });

    it("gives the view provider and the runtime view the same swapped view", () => {
        const seen = previewOf(draftOf({ calendar: { sources: [{ key: "jobs", display: DISPLAY_A_HID }] } }));

        expect(typePart(seen, "calendar")).toEqual({ sources: [{ key: "jobs", display: DISPLAY_A }] });
        expect(SEEN.configuration).toBe(seen);
    });

    it("swaps the same display hid in two sources", () => {
        const seen = previewOf(draftOf({
            calendar: { sources: [{ key: "jobs", display: DISPLAY_A_HID }, { key: "more", display: DISPLAY_A_HID }] },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [{ key: "jobs", display: DISPLAY_A }, { key: "more", display: DISPLAY_A }],
        });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_A_HID}`]);
    });

    it("keeps the display hid of a source while its display loads and swaps the other one", () => {
        delete CONFIG[`/displays/${DISPLAY_B_HID}`];
        const seen = previewOf(draftOf({
            calendar: { sources: [{ key: "jobs", display: DISPLAY_A_HID }, { key: "holidays", display: DISPLAY_B_HID }] },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [{ key: "jobs", display: DISPLAY_A }, { key: "holidays", display: DISPLAY_B_HID }],
        });
    });

    it("does not change the draft of the designer", () => {
        const sources = [{ key: "jobs", display: DISPLAY_A_HID, itemActions: [MENU_A_HID] }];
        previewOf(draftOf({ calendar: { sources } }));

        expect(sources).toEqual([{ key: "jobs", display: DISPLAY_A_HID, itemActions: [MENU_A_HID] }]);
    });

    it("hands the draft on as the same object when no source holds a hid", () => {
        const draft = draftOf({
            calendar: { sources: [{ key: "jobs", display: DISPLAY_A }, { key: "holidays" }], resource: { span: "day" } },
        });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(displayRequests()).toEqual([]);
    });

    it("swaps the hids in a list of displays", () => {
        const seen = previewOf(draftOf({ calendar: { sources: [], legendDisplays: [DISPLAY_B_HID, DISPLAY_A, DISPLAY_A_HID] } }));

        expect(typePart(seen, "calendar")).toEqual({ sources: [], legendDisplays: [DISPLAY_B, DISPLAY_A, DISPLAY_A] });
    });
});

describe("ViewPreview of a view type with a display inside an object", () => {
    it("swaps the display hid for the loaded display", () => {
        const seen = previewOf(draftOf({
            calendar: { sources: [], resource: { span: "week", lanes: { filter: "{}", display: DISPLAY_LANE_HID } } },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [],
            resource: { span: "week", lanes: { filter: "{}", display: DISPLAY_LANE } },
        });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_LANE_HID}`]);
    });

    // Such a display is one hid at most, like the display of a card list. The runtime view never
    // gets its hid when the display is already loaded.
    it("gives the runtime view the loaded display with the first render", () => {
        previewOf(draftOf({ calendar: { sources: [], resource: { lanes: { display: DISPLAY_LANE_HID } } } }));

        expect(SEEN.views.length).toBeGreaterThan(0);
        for (const view of SEEN.views) {
            expect(typePart(view as Record<string, unknown>, "calendar")).toEqual({ sources: [], resource: { lanes: { display: DISPLAY_LANE } } });
        }
    });

    it("keeps the display hid while the display loads", () => {
        delete CONFIG[`/displays/${DISPLAY_LANE_HID}`];
        const draft = draftOf({ calendar: { sources: [], resource: { lanes: { display: DISPLAY_LANE_HID } } } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });

    it("loads no display when the object on the way is missing", () => {
        const draft = draftOf({ calendar: { sources: [], resource: { span: "day" } } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(displayRequests()).toEqual([]);
    });
});

describe("ViewPreview of a view type with menus inside a list", () => {
    it("swaps the item action hids of every source and drops unknown ones", () => {
        const seen = previewOf(draftOf({
            calendar: {
                sources: [
                    { key: "jobs", itemActions: [MENU_B_HID, MENU_GONE_HID, MENU_A_HID] },
                    { key: "holidays", itemActions: [MENU_A_HID] },
                    { key: "plain" },
                ],
            },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [
                { key: "jobs", itemActions: [MENU_B, MENU_A] },
                { key: "holidays", itemActions: [MENU_A] },
                { key: "plain" },
            ],
        });
    });

    it("swaps the create action hid of a source and keeps a hid that no loaded menu has", () => {
        const seen = previewOf(draftOf({
            calendar: {
                sources: [
                    { key: "jobs", createAction: MENU_CREATE_HID },
                    { key: "holidays", createAction: MENU_GONE_HID },
                ],
            },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [
                { key: "jobs", createAction: MENU_CREATE },
                { key: "holidays", createAction: MENU_GONE_HID },
            ],
        });
    });

    it("leaves the edit form and the entity of a source as hids, they have no mark", () => {
        const draft = draftOf({ calendar: { sources: [{ key: "jobs", entity: "Entity.6179165c20b32aa362bfba22", editForm: FORM_HID }] } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(SEEN.paths.filter((path) => path.startsWith("/forms") || path.startsWith("/entities"))).toEqual([]);
    });

    it("keeps the menu hids of a source while the menus load, the display is swapped", () => {
        delete CONFIG["/menus"];
        const seen = previewOf(draftOf({
            calendar: { sources: [{ key: "jobs", display: DISPLAY_A_HID, createAction: MENU_CREATE_HID, itemActions: [MENU_A_HID] }] },
        }));

        expect(typePart(seen, "calendar")).toEqual({
            sources: [{ key: "jobs", display: DISPLAY_A, createAction: MENU_CREATE_HID, itemActions: [MENU_A_HID] }],
        });
    });

    it("swaps displays, menus and toolbar actions of one view together", () => {
        const seen = previewOf(draftOf(
            {
                calendar: {
                    sources: [{ key: "jobs", display: DISPLAY_A_HID, createAction: MENU_CREATE_HID, itemActions: [MENU_A_HID], editForm: FORM_HID }],
                    resource: { lanes: { display: DISPLAY_LANE_HID } },
                },
            },
            { actions: [MENU_B_HID] },
        ));

        expect(seen?.actions).toEqual([MENU_B]);
        expect(typePart(seen, "calendar")).toEqual({
            sources: [{ key: "jobs", display: DISPLAY_A, createAction: MENU_CREATE, itemActions: [MENU_A], editForm: FORM_HID }],
            resource: { lanes: { display: DISPLAY_LANE } },
        });
    });
});

describe("ViewPreview of the view types of today, with the added view type in the registry", () => {
    it("does not read the sources of another view type", () => {
        const draft = draftOf({
            table: { columns: [], sources: [{ key: "jobs", display: DISPLAY_A_HID, itemActions: [MENU_A_HID] }] },
        });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(displayRequests()).toEqual([]);
    });

    it("still swaps the display and the item actions of a card list", () => {
        const seen = previewOf(draftOf({ cardList: { display: DISPLAY_A_HID, columnsCount: 2, itemActions: [MENU_A_HID, MENU_GONE_HID] } }));

        expect(typePart(seen, "cardList")).toEqual({ display: DISPLAY_A, columnsCount: 2, itemActions: [MENU_A] });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_A_HID}`]);
    });

    it.each(["cardList", "listDetail"])("gives the runtime view of a %s the loaded display with the first render", (key) => {
        previewOf(draftOf({ [key]: { display: DISPLAY_A_HID } }));

        expect(SEEN.views.length).toBeGreaterThan(0);
        for (const view of SEEN.views) {
            expect(typePart(view as Record<string, unknown>, key)).toEqual({ display: DISPLAY_A });
        }
    });
});
