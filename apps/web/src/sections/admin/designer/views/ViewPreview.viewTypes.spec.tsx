import type { IBundle, IDisplay, IForm, IListResponse, IMenu, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ViewPreview } from "./ViewPreview";

/**
 * @file Pins what the view designer preview does for every view type (table, kanban, cardList,
 * listDetail, planner, calendar) and for a view without a view type. The designer keeps picked actions
 * and displays as hids. The preview swaps them for the loaded menus and displays before the runtime
 * view gets the view. The planner also has field and entity hids: a field comes from the view entity
 * or from a limit entity, a limit entity is loaded by its hid (E23 D4). The planner and the calendar
 * show their record rail only with a loaded edit form, so the preview loads a picked edit form too.
 * The tests read the view that the runtime view receives. The runtime view is read only, with its
 * actions (decision 23).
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
const FIELD_DAY_HID = "Field__dateOnly.6b0537cad1bb1f16c1b5f6c1";
const FIELD_POINTS_HID = "Field__number.6b053bbbda5bf7639b004190";
/** A field the designer added and did not save yet. */
const FIELD_PIN_TEMP_HID = "TmpField__boolean.1764000000";
const LIMIT_ENTITY_HID = "Entity.6b053bb8c5a337c75a5198ce";
const LIMIT_DAY_HID = "Field__date.6b053bbbbafa19a53451e1e9";
const LIMIT_VALUE_HID = "Field__number.6b053bbc29d636e66c97c432";

const PICK_MESSAGE = "Pick a view type to start designing.";
const NO_ENTITY_MESSAGE = "This view has no entity bound to it.";

const VIEW_TYPES = ["table", "kanban", "cardList", "listDetail", "planner"] as const;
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
const FORM = { _hid: FORM_HID, type: "form", name: "inquiryEdit", label: "Inquiry edit", layouts: [] } as unknown as IForm;

function fieldOf(hid: string, name: string, fieldType: string): Record<string, unknown> {
    return { _hid: hid, type: "field", name, label: name, fieldType };
}

const FIELD_DAY = fieldOf(FIELD_DAY_HID, "due", "dateOnly");
const FIELD_WEIGHT = fieldOf(FIELD_WEIGHT_HID, "rank", "number");
const FIELD_POINTS = fieldOf(FIELD_POINTS_HID, "points", "number");
const FIELD_PIN_TEMP = fieldOf(FIELD_PIN_TEMP_HID, "pinned", "boolean");
const LIMIT_DAY = fieldOf(LIMIT_DAY_HID, "day", "date");
const LIMIT_VALUE = fieldOf(LIMIT_VALUE_HID, "capacity", "number");
const LIMIT_ENTITY = {
    _hid: LIMIT_ENTITY_HID, type: "entity", bundle: BUNDLE_HID, name: "capacityDay", label: "Capacity day",
    fields: { day: LIMIT_DAY, capacity: LIMIT_VALUE },
};
/** The entity of a planner view with its fields, one of them not saved yet. */
const PLANNER_ENTITY = {
    _hid: "Entity.6179165c20b32aa362bfba21", type: "entity", bundle: BUNDLE_HID, name: "inquiry", label: "Inquiry",
    fields: { due: FIELD_DAY, rank: FIELD_WEIGHT, points: FIELD_POINTS, pinned: FIELD_PIN_TEMP },
} as unknown as IView["entity"];

const { CONFIG, SEEN } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    SEEN: { paths: [] as string[], view: undefined as unknown, configuration: undefined as unknown, props: undefined as Record<string, unknown> | undefined },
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
    default: (props: { view: unknown }) => {
        SEEN.view = props.view;
        SEEN.props = props;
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
    planner: { planner: { dateField: FIELD_DAY_HID, rankField: FIELD_WEIGHT_HID, cardDisplay: DISPLAY } },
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

function requestsOf(prefix: string): string[] {
    return SEEN.paths.filter((path) => path.startsWith(prefix));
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
    SEEN.props = undefined;
});

describe("ViewPreview without a view type", () => {
    it.each([
        ["an empty view type", {}],
        ["view type keys without a value", { table: undefined, kanban: undefined, cardList: undefined, listDetail: undefined, planner: undefined }],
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

    it("shows the runtime view read only, with its actions (decision 23)", () => {
        previewOf(draftOf(PLAIN[key]));

        expect(SEEN.props?.readOnly).toBe(true);
        expect(SEEN.props?.disableActions).toBeUndefined();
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

describe("ViewPreview of a planner view: item actions", () => {
    it("swaps the item action hids for the loaded menus and drops unknown ones", () => {
        const seen = previewOf(draftOf({
            planner: { ...PLAIN.planner.planner as object, itemActions: [MENU_B_HID, MENU_GONE_HID, MENU_A_HID], settings: { disableFilter: true } },
        }));

        expect(typePart(seen, "planner")).toEqual({
            dateField: FIELD_DAY_HID,
            rankField: FIELD_WEIGHT_HID,
            cardDisplay: DISPLAY,
            itemActions: [MENU_B, MENU_A],
            settings: { disableFilter: true },
        });
    });

    it("does not read row actions of a planner", () => {
        const draft = draftOf({ planner: { ...PLAIN.planner.planner as object, rowActions: [MENU_A_HID] } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });
});

describe("ViewPreview of a planner view: card display, fields and limit entities", () => {
    it("swaps the card display hid and the edit form hid for the loaded display and form", () => {
        CONFIG[`/forms/${FORM_HID}`] = FORM;
        const seen = previewOf(draftOf({ planner: { cardDisplay: DISPLAY_HID, editForm: FORM_HID } }));

        expect(typePart(seen, "planner")).toEqual({ cardDisplay: DISPLAY, editForm: FORM });
        expect(displayRequests()).toEqual([`/displays/${DISPLAY_HID}`]);
        expect(requestsOf("/forms")).toEqual([`/forms/${FORM_HID}`]);
    });

    it("keeps the edit form hid while the form loads", () => {
        const seen = previewOf(draftOf({ planner: { cardDisplay: DISPLAY, editForm: FORM_HID } }));

        expect(typePart(seen, "planner")).toEqual({ cardDisplay: DISPLAY, editForm: FORM_HID });
    });

    it("swaps the field hids for the fields of the view entity without a request, also a field not saved yet", () => {
        const seen = previewOf(draftOf({
            planner: {
                dateField: FIELD_DAY_HID,
                rankField: FIELD_WEIGHT_HID,
                pinField: FIELD_PIN_TEMP_HID,
                cardDisplay: DISPLAY,
                capacities: [{ key: "people", label: "People", sumField: FIELD_POINTS_HID, limit: { value: 4 } }],
            },
        }, { entity: PLANNER_ENTITY }));

        expect(typePart(seen, "planner")).toEqual({
            dateField: FIELD_DAY,
            rankField: FIELD_WEIGHT,
            pinField: FIELD_PIN_TEMP,
            cardDisplay: DISPLAY,
            capacities: [{ key: "people", label: "People", sumField: FIELD_POINTS, limit: { value: 4 } }],
        });
        expect(requestsOf("/fields")).toEqual([]);
        expect(requestsOf("/entities")).toEqual([]);
    });

    it("loads every limit entity once and takes the limit fields from it", () => {
        CONFIG[`/entities/${LIMIT_ENTITY_HID}`] = LIMIT_ENTITY;
        const fromEntity = { entity: LIMIT_ENTITY_HID, dateField: LIMIT_DAY_HID, valueField: LIMIT_VALUE_HID, filter: "{}" };
        const seen = previewOf(draftOf({
            planner: {
                cardDisplay: DISPLAY,
                capacities: [
                    { key: "a", label: "A", sumField: FIELD_POINTS_HID, limit: { fromEntity } },
                    { key: "b", label: "B", sumField: FIELD_POINTS_HID, limit: { fromEntity } },
                ],
            },
        }, { entity: PLANNER_ENTITY }));

        const loaded = { entity: LIMIT_ENTITY, dateField: LIMIT_DAY, valueField: LIMIT_VALUE, filter: "{}" };
        expect(typePart(seen, "planner")?.capacities).toEqual([
            { key: "a", label: "A", sumField: FIELD_POINTS, limit: { fromEntity: loaded } },
            { key: "b", label: "B", sumField: FIELD_POINTS, limit: { fromEntity: loaded } },
        ]);
        expect(requestsOf("/entities")).toEqual([`/entities/${LIMIT_ENTITY_HID}`]);
    });

    it("takes the limit fields from a limit entity that is already an object and loads nothing", () => {
        const seen = previewOf(draftOf({
            planner: {
                cardDisplay: DISPLAY,
                capacities: [{ key: "a", label: "A", sumField: FIELD_POINTS, limit: { fromEntity: { entity: LIMIT_ENTITY, dateField: LIMIT_DAY_HID, valueField: LIMIT_VALUE_HID } } }],
            },
        }, { entity: PLANNER_ENTITY }));

        expect(typePart(seen, "planner")?.capacities).toEqual([
            { key: "a", label: "A", sumField: FIELD_POINTS, limit: { fromEntity: { entity: LIMIT_ENTITY, dateField: LIMIT_DAY, valueField: LIMIT_VALUE } } },
        ]);
        expect(requestsOf("/entities")).toEqual([]);
    });

    it("keeps the limit entity and its field hids while the entity loads, and a field hid no entity has", () => {
        const draft = draftOf({
            planner: {
                dateField: "Field__dateOnly.6b053bbc813db82617deab71",
                cardDisplay: DISPLAY,
                capacities: [{ key: "a", label: "A", limit: { fromEntity: { entity: LIMIT_ENTITY_HID, dateField: LIMIT_DAY_HID, valueField: LIMIT_VALUE_HID } } }],
            },
        }, { entity: PLANNER_ENTITY });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(requestsOf("/entities")).toEqual([`/entities/${LIMIT_ENTITY_HID}`]);
    });

    it("does not change the draft of the designer", () => {
        CONFIG[`/entities/${LIMIT_ENTITY_HID}`] = LIMIT_ENTITY;
        const capacities = [{ key: "a", label: "A", sumField: FIELD_POINTS_HID, limit: { fromEntity: { entity: LIMIT_ENTITY_HID, dateField: LIMIT_DAY_HID, valueField: LIMIT_VALUE_HID } } }];
        const draft = draftOf({ planner: { dateField: FIELD_DAY_HID, cardDisplay: DISPLAY_HID, capacities } }, { entity: PLANNER_ENTITY });
        const before = JSON.stringify(draft);

        previewOf(draft);

        expect(JSON.stringify(draft)).toBe(before);
    });

    it("does not swap fields of another view type", () => {
        const draft = draftOf({ kanban: { columns: FIELD_DAY_HID, weight: FIELD_WEIGHT_HID, cardDisplay: DISPLAY, dateField: FIELD_DAY_HID } }, { entity: PLANNER_ENTITY });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
    });
});

describe("ViewPreview of a calendar view: the edit form", () => {
    /** The part of the received view that belongs to the calendar. */
    const calendarPart = (view: Record<string, unknown> | undefined): Record<string, unknown> | undefined =>
        (view?.viewType as Record<string, Record<string, unknown>> | undefined)?.calendar;

    it("swaps an edit form the calendar editor picked as a hid for the loaded form, so the rail shows", () => {
        CONFIG[`/forms/${FORM_HID}`] = FORM;
        const seen = previewOf(draftOf({ calendar: { display: DISPLAY, editForm: FORM_HID } }));

        expect(calendarPart(seen)).toEqual({ display: DISPLAY, editForm: FORM });
        expect(requestsOf("/forms")).toEqual([`/forms/${FORM_HID}`]);
    });

    it("keeps a loaded edit form and loads nothing for it", () => {
        const draft = draftOf({ calendar: { display: DISPLAY, editForm: FORM } });
        const seen = previewOf(draft);

        expect(seen).toBe(draft);
        expect(requestsOf("/forms")).toEqual([]);
    });

    it("loads no form for a calendar without an edit form", () => {
        previewOf(draftOf({ calendar: { display: DISPLAY, editForm: "" } }));

        expect(requestsOf("/forms")).toEqual([]);
    });
});

describe("ViewPreview display requests per view type", () => {
    it.each([
        ["table", { table: { columns: [], display: DISPLAY_HID, cardDisplay: DISPLAY_HID } }, []],
        ["kanban", { kanban: { columns: FIELD_STATE_HID, weight: FIELD_WEIGHT_HID, cardDisplay: DISPLAY_HID, display: DISPLAY_HID } }, []],
        ["cardList", { cardList: { display: DISPLAY_HID, columnsCount: 3 } }, [`/displays/${DISPLAY_HID}`]],
        ["listDetail", { listDetail: { display: DISPLAY_HID } }, [`/displays/${DISPLAY_HID}`]],
        ["planner", { planner: { cardDisplay: DISPLAY_HID, display: DISPLAY_HID } }, [`/displays/${DISPLAY_HID}`]],
    ])("%s", (_key, viewType, expected) => {
        previewOf(draftOf(viewType));

        expect(displayRequests()).toEqual(expected);
    });
});
