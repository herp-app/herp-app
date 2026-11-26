import type { IBundle, IDisplay, IListResponse, IMenu, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ViewPreview } from "./ViewPreview";

/**
 * @file Pins what the view designer preview does for every view type (table, kanban, cardList,
 * listDetail) and for a view without a view type. The designer keeps picked actions and displays
 * as hids. The preview swaps them for the loaded menus and displays before the runtime view gets
 * the view. The tests read the view that the runtime view receives.
 */

const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const MENU_A_HID = "Menu.6179165c20b32aa362bfba41";
const MENU_B_HID = "Menu.6179165c20b32aa362bfba42";
const MENU_DETAIL_HID = "Menu.6179165c20b32aa362bfba43";
const MENU_GONE_HID = "Menu.6179165c20b32aa362bfba49";
const DISPLAY_HID = "Display.6179165c20b32aa362bfba51";
const FORM_HID = "Form.6179165c20b32aa362bfba61";
const FIELD_STATE_HID = "Field__enumeration.6179165c20b32aa362bfba71";
const FIELD_WEIGHT_HID = "Field__number.6179165c20b32aa362bfba72";

const PICK_MESSAGE = "Pick a view type to start designing.";
const NO_ENTITY_MESSAGE = "This view has no entity bound to it.";

const VIEW_TYPES = ["table", "kanban", "cardList", "listDetail"] as const;
type TypeKey = (typeof VIEW_TYPES)[number];

/** A view as the designer holds it. A picked action or display is still a hid string. */
type DraftView = Omit<IView, "viewType" | "actions" | "entity"> & {
    viewType: Record<string, unknown>;
    actions?: unknown[];
    entity?: IView["entity"];
};

const BUNDLES: IListResponse<IBundle> = {
    data: [{ _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" }],
    length: 1,
};

function menuOf(hid: string, name: string): IMenu {
    return { _hid: hid, type: "menu", name, label: name, action: { link: `/${name}` } } as unknown as IMenu;
}

const MENU_A = menuOf(MENU_A_HID, "open");
const MENU_B = menuOf(MENU_B_HID, "archive");
const MENU_DETAIL = menuOf(MENU_DETAIL_HID, "showInquiry");
const MENUS: IMenu[] = [MENU_A, MENU_B, MENU_DETAIL];

const DISPLAY = { _hid: DISPLAY_HID, type: "display", name: "inquiryCard", label: "Inquiry card", layouts: [] } as unknown as IDisplay;

const { CONFIG, SEEN } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    SEEN: { paths: [] as string[], view: undefined as unknown, configuration: undefined as unknown },
}));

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
        return <div data-testid="runtime-view" />;
    },
}));

vi.mock("../../../../ui/section/ScopedSectionActions", () => ({
    ScopedSectionActions: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// The smallest draft of each view type. It holds nothing the preview swaps.
const PLAIN: Record<TypeKey, Record<string, unknown>> = {
    table: { table: { columns: [] } },
    kanban: { kanban: { columns: FIELD_STATE_HID, weight: FIELD_WEIGHT_HID, cardDisplay: DISPLAY } },
    cardList: { cardList: { display: DISPLAY, columnsCount: 3 } },
    listDetail: { listDetail: { display: DISPLAY } },
};

function draftOf(viewType: Record<string, unknown>, extra: Partial<DraftView> = {}): DraftView {
    return {
        _hid: "View.6179165c20b32aa362bfba31",
        type: "view",
        bundle: BUNDLE_HID,
        name: "inquiries",
        label: "Inquiries",
        viewType,
        entity: { _hid: "Entity.6179165c20b32aa362bfba21", type: "entity", bundle: BUNDLE_HID, name: "inquiry", label: "Inquiry", fields: {} },
        ...extra,
    };
}

/** Renders the preview and gives back the view that the runtime view received. */
function previewOf(draft: DraftView): Record<string, unknown> | undefined {
    render(<ViewPreview view={draft as unknown as IView} />);
    return SEEN.view as Record<string, unknown> | undefined;
}

/** The part of the received view that belongs to one view type. */
function typePart(view: Record<string, unknown> | undefined, key: TypeKey): Record<string, unknown> | undefined {
    const viewType = view?.viewType as Record<string, Record<string, unknown>> | undefined;
    return viewType?.[key];
}

function displayRequests(): string[] {
    return SEEN.paths.filter((path) => path.startsWith("/displays"));
}

beforeEach(() => {
    CONFIG["/bundles"] = BUNDLES;
    CONFIG["/menus"] = MENUS;
    CONFIG[`/displays/${DISPLAY_HID}`] = DISPLAY;
});

afterEach(() => {
    cleanup();
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
    SEEN.paths.length = 0;
    SEEN.view = undefined;
    SEEN.configuration = undefined;
});

describe("ViewPreview without a view type", () => {
    it.each([
        ["an empty view type", {}],
        ["view type keys without a value", { table: undefined, kanban: undefined, cardList: undefined, listDetail: undefined }],
    ])("asks to pick a view type for %s", (_name, viewType) => {
        const seen = previewOf(draftOf(viewType, { actions: [MENU_A_HID] }));

        expect(screen.getByText(PICK_MESSAGE)).toBeTruthy();
        expect(screen.queryByTestId("view-provider")).toBeNull();
        expect(screen.queryByTestId("runtime-view")).toBeNull();
        expect(seen).toBeUndefined();
    });

    it("asks to pick a view type first, also when the entity is missing", () => {
        previewOf(draftOf({}, { entity: undefined }));

        expect(screen.getByText(PICK_MESSAGE)).toBeTruthy();
        expect(screen.queryByText(NO_ENTITY_MESSAGE)).toBeNull();
    });
});

describe.each(VIEW_TYPES)("ViewPreview of a %s view", (key) => {
    it("mounts the runtime view and shows no message", () => {
        previewOf(draftOf(PLAIN[key]));

        expect(screen.getByTestId("view-provider")).toBeTruthy();
        expect(screen.getByTestId("runtime-view")).toBeTruthy();
        expect(screen.queryByText(PICK_MESSAGE)).toBeNull();
        expect(screen.queryByText(NO_ENTITY_MESSAGE)).toBeNull();
    });

    it("asks for an entity when the view has none", () => {
        previewOf(draftOf(PLAIN[key], { entity: undefined }));

        expect(screen.getByText(NO_ENTITY_MESSAGE)).toBeTruthy();
        expect(screen.queryByText(PICK_MESSAGE)).toBeNull();
        expect(screen.queryByTestId("runtime-view")).toBeNull();
    });

    it("hands the draft on as the same object when there is nothing to swap", () => {
        const draft = draftOf(PLAIN[key]);
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(SEEN.configuration).toBe(draft);
    });

    it("gives the view provider and the runtime view the same swapped view", () => {
        const seen = previewOf(draftOf(PLAIN[key], { actions: [MENU_A_HID] }));

        expect(seen?.actions).toEqual([MENU_A]);
        expect(SEEN.configuration).toBe(seen);
    });

    it("swaps the toolbar action hids for the loaded menus and drops unknown ones", () => {
        const draft = draftOf(PLAIN[key], { actions: [MENU_B_HID, MENU_GONE_HID, MENU_A_HID] });
        const seen = previewOf(draft);

        expect(seen?.actions).toEqual([MENU_B, MENU_A]);
        // The rest of the view type stays as the designer holds it.
        expect(typePart(seen, key)).toEqual(PLAIN[key][key]);
        // The draft of the designer is not changed.
        expect(draft.actions).toEqual([MENU_B_HID, MENU_GONE_HID, MENU_A_HID]);
    });

    it("keeps the toolbar action hids while the menus load", () => {
        delete CONFIG["/menus"];
        const draft = draftOf(PLAIN[key], { actions: [MENU_A_HID] });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });
});

describe("ViewPreview of a table view: row actions", () => {
    it("swaps the row action hids for the loaded menus and drops unknown ones", () => {
        const columns = [{ field: "Field__string.6179165c20b32aa362bfba73", sortable: true }];
        const seen = previewOf(draftOf({
            table: { columns, rowActions: [MENU_A_HID, MENU_GONE_HID, MENU_B_HID], settings: { hideHeader: true } },
        }));

        expect(typePart(seen, "table")).toEqual({
            columns,
            rowActions: [MENU_A, MENU_B],
            settings: { hideHeader: true },
        });
    });

    it("keeps a row action that is an object with an action but without a hid", () => {
        const inline = { name: "inline", action: { link: "/inline" } };
        const seen = previewOf(draftOf({ table: { columns: [], rowActions: [inline, { name: "noAction" }] } }));

        expect(typePart(seen, "table")?.rowActions).toEqual([inline]);
    });

    it("does not read item actions of a table", () => {
        const draft = draftOf({ table: { columns: [], itemActions: [MENU_A_HID] } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });
});

describe("ViewPreview of a kanban view: item actions", () => {
    it("swaps the item action hids for the loaded menus and drops unknown ones", () => {
        const seen = previewOf(draftOf({
            kanban: {
                columns: FIELD_STATE_HID,
                weight: FIELD_WEIGHT_HID,
                cardDisplay: DISPLAY,
                itemActions: [MENU_GONE_HID, MENU_B_HID, MENU_A_HID],
                settings: { disableFilter: true },
            },
        }));

        expect(typePart(seen, "kanban")).toEqual({
            columns: FIELD_STATE_HID,
            weight: FIELD_WEIGHT_HID,
            cardDisplay: DISPLAY,
            itemActions: [MENU_B, MENU_A],
            settings: { disableFilter: true },
        });
    });

    it("leaves the card display and the edit form as hids and loads no display", () => {
        const draft = draftOf({
            kanban: { columns: FIELD_STATE_HID, weight: FIELD_WEIGHT_HID, cardDisplay: DISPLAY_HID, editForm: FORM_HID },
        });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(displayRequests()).toEqual([]);
    });

    it("does not read row actions of a kanban", () => {
        const draft = draftOf({ kanban: { ...PLAIN.kanban.kanban as object, rowActions: [MENU_A_HID] } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });
});

describe("ViewPreview of a cardList view: display and item actions", () => {
    it("swaps the display hid for the loaded display", () => {
        const seen = previewOf(draftOf({ cardList: { display: DISPLAY_HID, columnsCount: 4, settings: { disablePagination: true } } }));

        expect(typePart(seen, "cardList")).toEqual({
            display: DISPLAY,
            columnsCount: 4,
            settings: { disablePagination: true },
        });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_HID}`]);
    });

    it("keeps the display hid while the display loads", () => {
        delete CONFIG[`/displays/${DISPLAY_HID}`];
        const draft = draftOf({ cardList: { display: DISPLAY_HID, columnsCount: 4 } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });

    it("loads no display when the draft holds the display as an object", () => {
        previewOf(draftOf(PLAIN.cardList));

        expect(displayRequests()).toEqual([]);
    });

    it("swaps the item action hids for the loaded menus and drops unknown ones", () => {
        const seen = previewOf(draftOf({
            cardList: { display: DISPLAY_HID, columnsCount: 2, itemActions: [MENU_A_HID, MENU_GONE_HID, MENU_B_HID] },
        }));

        expect(typePart(seen, "cardList")).toEqual({
            display: DISPLAY,
            columnsCount: 2,
            itemActions: [MENU_A, MENU_B],
        });
    });

    it("swaps the display also while the menus load", () => {
        delete CONFIG["/menus"];
        const seen = previewOf(draftOf({ cardList: { display: DISPLAY_HID, columnsCount: 2, itemActions: [MENU_A_HID] } }));

        expect(typePart(seen, "cardList")).toEqual({ display: DISPLAY, columnsCount: 2, itemActions: [MENU_A_HID] });
    });
});

describe("ViewPreview of a listDetail view: display, detail action and item actions", () => {
    it("swaps the display hid for the loaded display", () => {
        const seen = previewOf(draftOf({ listDetail: { display: DISPLAY_HID, settings: { disableSorting: true } } }));

        expect(typePart(seen, "listDetail")).toEqual({ display: DISPLAY, settings: { disableSorting: true } });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_HID}`]);
    });

    it("keeps the display hid while the display loads", () => {
        delete CONFIG[`/displays/${DISPLAY_HID}`];
        const draft = draftOf({ listDetail: { display: DISPLAY_HID } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });

    it("loads no display when the draft holds the display as an object or has none", () => {
        previewOf(draftOf(PLAIN.listDetail));
        cleanup();
        previewOf(draftOf({ listDetail: {} }));

        expect(displayRequests()).toEqual([]);
    });

    it("swaps the detail action hid for the loaded menu", () => {
        const seen = previewOf(draftOf({ listDetail: { display: DISPLAY, detailAction: MENU_DETAIL_HID } }));

        expect(typePart(seen, "listDetail")).toEqual({ display: DISPLAY, detailAction: MENU_DETAIL });
    });

    it("keeps a detail action hid that no loaded menu has", () => {
        const seen = previewOf(draftOf({
            listDetail: { display: DISPLAY, detailAction: MENU_GONE_HID, itemActions: [MENU_A_HID] },
        }));

        expect(typePart(seen, "listDetail")).toEqual({
            display: DISPLAY,
            detailAction: MENU_GONE_HID,
            itemActions: [MENU_A],
        });
    });

    it("keeps a detail action that is already a menu object", () => {
        const draft = draftOf({ listDetail: { display: DISPLAY, detailAction: MENU_DETAIL } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });

    it("swaps the item action hids for the loaded menus and drops unknown ones", () => {
        const seen = previewOf(draftOf({
            listDetail: { display: DISPLAY, itemActions: [MENU_B_HID, MENU_GONE_HID, MENU_A_HID] },
        }));

        expect(typePart(seen, "listDetail")).toEqual({ display: DISPLAY, itemActions: [MENU_B, MENU_A] });
    });

    it("swaps display, detail action, item actions and toolbar actions together", () => {
        const seen = previewOf(draftOf(
            { listDetail: { display: DISPLAY_HID, detailAction: MENU_DETAIL_HID, itemActions: [MENU_A_HID] } },
            { actions: [MENU_B_HID] },
        ));

        expect(seen?.actions).toEqual([MENU_B]);
        expect(typePart(seen, "listDetail")).toEqual({
            display: DISPLAY,
            detailAction: MENU_DETAIL,
            itemActions: [MENU_A],
        });
    });

    it("does not read a detail action of another view type", () => {
        const draft = draftOf({ cardList: { display: DISPLAY, columnsCount: 2, detailAction: MENU_DETAIL_HID } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });
});

describe("ViewPreview display requests per view type", () => {
    it.each([
        ["table", { table: { columns: [], display: DISPLAY_HID, cardDisplay: DISPLAY_HID } }, []],
        ["kanban", { kanban: { columns: FIELD_STATE_HID, weight: FIELD_WEIGHT_HID, cardDisplay: DISPLAY_HID, display: DISPLAY_HID } }, []],
        ["cardList", { cardList: { display: DISPLAY_HID, columnsCount: 3 } }, [`/displays/${DISPLAY_HID}`]],
        ["listDetail", { listDetail: { display: DISPLAY_HID } }, [`/displays/${DISPLAY_HID}`]],
    ])("%s", (_key, viewType, expected) => {
        previewOf(draftOf(viewType));

        expect(displayRequests()).toEqual(expected);
    });
});
