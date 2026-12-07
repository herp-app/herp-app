import type { IEntity, IMenu, IView } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ViewSidebar from "./ViewSidebar";
import { VIEW_TYPE_DESIGNERS } from "./viewTypeDesigner";

/**
 * @file Pin tests of the view designer sidebar for every view type (table, kanban, cardList,
 * listDetail, planner) and for a view with no view type yet. They pin what the sidebar shows today.
 * This is the label of the type, the editors of the type inside their fieldsets, the action
 * list of the type with its hids, the key a changed action list is written to and the block
 * settings the switches read. The view types move into a registry and these tests must stay green.
 * The planner hides the shared switches sorting and pagination, and with them the default sort and the limit.
 * The switches are kit Switches (`role="switch"`, `aria-checked`).
 */

type Kind = "table" | "kanban" | "cardList" | "listDetail" | "planner";
const KINDS: ReadonlyArray<Kind> = ["table", "kanban", "cardList", "listDetail", "planner"];

type EditorProps = { view: IView; onViewTypeChange: (next: IView["viewType"]) => void };

type ActionsListProps = {
    bundle: string;
    entityHid?: string;
    actions: string[];
    onActionsChange: (next: string[]) => void;
    parentMenuHid?: string;
    allMenus: IMenu[] | undefined;
    title?: string;
    subtitle?: string;
    suggestedActionKind?: string;
};

/** What the stand-in of ActionsList prints of its props. */
type PrintedActionsList = {
    title: string;
    subtitle: string;
    suggestedActionKind: string;
    actions: string[];
    bundle: string;
    entityHid: string;
    parentMenuHid: string;
    menus: string[];
};

const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const ENTITY_HID = "Entity.6179165c20b32aa362bfba21";
const VIEW_HID = "View.6179165c20b32aa362bfba31";
const NAV_MENU_HID = "Menu.6179165c20b32aa362bfba41";
const VIEW_ACTION_HID = "Menu.6179165c20b32aa362bfba42";
// The stand-in of ActionsList replaces its list with this one action.
const PICKED_ACTION_HID = "Menu.6179165c20b32aa362bfba4f";
// The stand-in of every editor sends this view type up.
const EDITOR_CHANGE: IView["viewType"] = { table: { columns: [] } };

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

vi.mock("../../../../components/layout/components/LayoutFieldset", () => ({
    LayoutFieldsetRaw: ({ label, children }: { label: string; children: ReactNode }) => (
        <section data-testid="fieldset" data-label={label}>{children}</section>
    ),
}));

vi.mock("./viewSidebar/TableColumnsEditor", () => ({
    TableColumnsEditor: (props: EditorProps) => <EditorStandIn name="TableColumnsEditor" {...props} />,
}));
vi.mock("./viewSidebar/KanbanColumnItemsEditor", () => ({
    KanbanColumnItemsEditor: (props: EditorProps) => <EditorStandIn name="KanbanColumnItemsEditor" {...props} />,
}));
vi.mock("./viewSidebar/KanbanBindingsEditor", () => ({
    KanbanBindingsEditor: (props: EditorProps) => <EditorStandIn name="KanbanBindingsEditor" {...props} />,
}));
vi.mock("./viewSidebar/CardListSidebar", () => ({
    CardListSidebar: (props: EditorProps) => <EditorStandIn name="CardListSidebar" {...props} />,
}));
vi.mock("./viewSidebar/ListDetailSidebar", () => ({
    ListDetailSidebar: (props: EditorProps) => <EditorStandIn name="ListDetailSidebar" {...props} />,
}));
vi.mock("./viewSidebar/PlannerSidebar", () => ({
    PlannerSidebar: (props: EditorProps) => <EditorStandIn name="PlannerSidebar" {...props} />,
}));

vi.mock("./viewSidebar/ActionsList", () => ({
    ActionsList: (props: ActionsListProps) => <ActionsListStandIn {...props} />,
}));

vi.mock("./viewSidebar/DefaultSortSetting", () => ({
    DefaultSortSetting: ({ value }: { value: string }) => <span data-testid="default-sort">{value}</span>,
}));

vi.mock("./viewSidebar/ViewMenuBlock", () => ({ ViewMenuBlock: () => null }));
vi.mock("./ViewSettingsSidebar", () => ({ default: () => null }));
vi.mock("../_shared/DefaultFilterSetting", () => ({ DefaultFilterSetting: () => null }));
vi.mock("./PredefinedFiltersSetting", () => ({ PredefinedFiltersSetting: () => null }));

/** Stands in for an editor of a view type. It prints the view it got and sends a change on click. */
function EditorStandIn({ name, view, onViewTypeChange }: EditorProps & { name: string }) {
    return (
        <button
            type="button"
            data-editor={name}
            data-view-hid={String(view._hid)}
            data-view-type={JSON.stringify(view.viewType ?? null)}
            onClick={() => onViewTypeChange(EDITOR_CHANGE)}
        >
            {`editor ${name}`}
        </button>
    );
}

/** Stands in for ActionsList. It prints its props and replaces the list on click. */
function ActionsListStandIn(props: ActionsListProps) {
    const printed: PrintedActionsList = {
        title: props.title ?? "(default)",
        subtitle: props.subtitle ?? "(default)",
        suggestedActionKind: props.suggestedActionKind ?? "(default)",
        actions: props.actions,
        bundle: props.bundle,
        entityHid: props.entityHid ?? "(none)",
        parentMenuHid: props.parentMenuHid ?? "(none)",
        menus: (props.allMenus ?? []).map((menu) => menu._hid),
    };
    return (
        <button
            type="button"
            data-testid="actions-list"
            data-props={JSON.stringify(printed)}
            onClick={() => props.onActionsChange([PICKED_ACTION_HID])}
        >
            actions
        </button>
    );
}

/** The menu that opens the view. Created actions hang below it. */
const NAV_MENU: IMenu = {
    _hid: NAV_MENU_HID,
    type: "menu",
    bundle: BUNDLE_HID,
    name: "inquiries",
    label: "Inquiries",
    action: { _hid: "", link: { _hid: VIEW_HID, type: "view", bundle: BUNDLE_HID, name: "inquiries" } },
};

/** A stored action can be a hid or the loaded menu. The sidebar shows both as hid. */
function loadedMenu(hid: string): IMenu {
    return { _hid: hid, type: "menu", bundle: BUNDLE_HID, name: "action", label: "Action", action: { _hid: "" } };
}

/** The hids of the actions every view type stores in its own list. */
const TYPE_ACTION_HIDS: Record<Kind, [string, string]> = {
    table: ["Menu.6179165c20b32aa362bfba51", "Menu.6179165c20b32aa362bfba52"],
    kanban: ["Menu.6179165c20b32aa362bfba61", "Menu.6179165c20b32aa362bfba62"],
    cardList: ["Menu.6179165c20b32aa362bfba71", "Menu.6179165c20b32aa362bfba72"],
    listDetail: ["Menu.6179165c20b32aa362bfba81", "Menu.6179165c20b32aa362bfba82"],
    planner: ["Menu.6b0537c93cc6fe4ac2ed100e", "Menu.6b0537c9a4f21c59ebf819a6"],
};

/** The first action is stored as hid, the second one as loaded menu. */
function storedActions(kind: Kind): Array<string | IMenu> {
    const [first, second] = TYPE_ACTION_HIDS[kind];
    return [first, loadedMenu(second)];
}

/** The configuration of every view type as the api stores it. Every type switches another setting off. */
const TYPE_CONFIGS: Record<Kind, Record<string, unknown>> = {
    table: {
        columns: [{ field: "Field__string.6179165c20b32aa362bfba91", sortable: true }],
        rowActions: storedActions("table"),
        settings: { disableFilter: true, hideHeader: true },
    },
    kanban: {
        columns: "Field__enumeration.6179165c20b32aa362bfba92",
        weight: "Field__number.6179165c20b32aa362bfba93",
        cardDisplay: "Display.6179165c20b32aa362bfba94",
        editForm: "Form.6179165c20b32aa362bfba95",
        itemActions: storedActions("kanban"),
        settings: { disableSorting: true },
    },
    cardList: {
        display: "Display.6179165c20b32aa362bfba96",
        columnsCount: 3,
        itemActions: storedActions("cardList"),
        settings: { disablePagination: true },
    },
    listDetail: {
        display: "Display.6179165c20b32aa362bfba97",
        detailAction: "Menu.6179165c20b32aa362bfba98",
        itemActions: storedActions("listDetail"),
        settings: { disableBulkOperations: true },
    },
    planner: {
        dateField: "Field__dateOnly.6b0537caa39c1ab530158379",
        rankField: "Field__number.6b0537caa2e98a66358dc8f2",
        cardDisplay: "Display.6b0537ca42dd8fd54cb59f7b",
        itemActions: storedActions("planner"),
        settings: { disableFilter: true, disableBulkOperations: true },
    },
};

/** What the area "Display options" shows. A switch is "absent" when the sidebar does not show it. */
type DisplayOptions = {
    filterBar: boolean;
    sorting: boolean | "absent";
    pagination: boolean | "absent";
    bulkOperations: boolean;
    header: boolean | "absent";
    defaultSort: string | "absent";
    limit: string | "absent";
};

type Expected = {
    /** The text of the chip under "View type". */
    label: string;
    /** The fieldsets of the type with the editors inside, in their order. */
    fieldsets: Array<[string, string[]]>;
    /** The key of the type's own action list. */
    actionsKey: "rowActions" | "itemActions";
    actionsTitle: string;
    actionsSubtitle: string;
    /** The display options with the settings of TYPE_CONFIGS. */
    displayOptions: DisplayOptions;
    /** The settings that go up after a click on the switch "Filter bar". */
    settingsAfterFilterClick: Record<string, boolean>;
};

const ALL_ON: DisplayOptions = {
    filterBar: true,
    sorting: true,
    pagination: true,
    bulkOperations: true,
    header: "absent",
    defaultSort: "absent",
    limit: "absent",
};

const EXPECTED: Record<Kind, Expected> = {
    table: {
        label: "Table",
        fieldsets: [["Columns", ["TableColumnsEditor"]]],
        actionsKey: "rowActions",
        actionsTitle: "Row actions",
        actionsSubtitle: "Per-row buttons shown beside each table row.",
        displayOptions: { ...ALL_ON, filterBar: false, header: false },
        settingsAfterFilterClick: { disableFilter: false, hideHeader: true },
    },
    kanban: {
        label: "Kanban",
        fieldsets: [["Columns", ["KanbanColumnItemsEditor"]], ["Card & sidebar", ["KanbanBindingsEditor"]]],
        actionsKey: "itemActions",
        actionsTitle: "Item actions",
        actionsSubtitle: "Per-card buttons shown on each kanban card.",
        displayOptions: { ...ALL_ON, sorting: false, defaultSort: "{\"createdAt\":-1}" },
        settingsAfterFilterClick: { disableSorting: true, disableFilter: true },
    },
    cardList: {
        label: "Card List",
        fieldsets: [["Card & columns", ["CardListSidebar"]]],
        actionsKey: "itemActions",
        actionsTitle: "Item actions",
        actionsSubtitle: "Per-card buttons shown on each card.",
        displayOptions: { ...ALL_ON, pagination: false, limit: "25" },
        settingsAfterFilterClick: { disablePagination: true, disableFilter: true },
    },
    listDetail: {
        label: "List and detail",
        fieldsets: [["List & detail", ["ListDetailSidebar"]]],
        actionsKey: "itemActions",
        actionsTitle: "Item actions",
        actionsSubtitle: "Per-item buttons shown on each list item.",
        displayOptions: { ...ALL_ON, bulkOperations: false },
        settingsAfterFilterClick: { disableBulkOperations: true, disableFilter: true },
    },
    planner: {
        label: "Planner",
        fieldsets: [["Planner", ["PlannerSidebar"]]],
        actionsKey: "itemActions",
        actionsTitle: "Item actions",
        actionsSubtitle: "Per-card buttons shown on each planner card.",
        displayOptions: { ...ALL_ON, filterBar: false, bulkOperations: false, sorting: "absent", pagination: "absent" },
        settingsAfterFilterClick: { disableFilter: false, disableBulkOperations: true },
    },
};

/** The fieldsets every view shows below the fieldsets of its type. None of them holds a type editor. */
const COMMON_FIELDSETS: Array<[string, string[]]> = [
    ["Menu", []],
    ["Display options", []],
    ["Default filter", []],
    ["Predefined filters", []],
    ["Metadata", []],
];

/** A view type object with the given types, in the given key order. */
function viewTypeOf(...kinds: Kind[]): IView["viewType"] {
    const viewType: Record<string, unknown> = {};
    for (const kind of kinds) viewType[kind] = TYPE_CONFIGS[kind];
    return viewType as IView["viewType"];
}

const ENTITY: IEntity = { _hid: ENTITY_HID, type: "entity", bundle: BUNDLE_HID, name: "inquiry", label: "Inquiry", fields: {} };

function viewOf(viewType: IView["viewType"]): IView {
    return {
        _hid: VIEW_HID,
        type: "view",
        bundle: BUNDLE_HID,
        name: "inquiries",
        label: "Inquiries",
        viewType,
        entity: ENTITY,
        actions: [loadedMenu(VIEW_ACTION_HID)],
        defaultSort: "{\"createdAt\":-1}",
        defaultLimit: 25,
    };
}

function renderSidebar(view: IView) {
    const callbacks = {
        onChangeViewType: vi.fn(),
        onSettingsChange: vi.fn(),
        onActionsChange: vi.fn(),
        onDefaultFilterChange: vi.fn(),
        onPredefinedFiltersChange: vi.fn(),
        onDefaultSortChange: vi.fn(),
        onDefaultLimitChange: vi.fn(),
        onViewTypeChange: vi.fn(),
        onMetadataChange: vi.fn(),
    };
    render(<ViewSidebar view={view} metadata={{}} {...callbacks} />);
    return callbacks;
}

/** The text of the chip. The chip sits right before the button "Change". */
function kindLabel(): string {
    return screen.getByRole("button", { name: "Change" }).previousElementSibling?.textContent ?? "";
}

/** All fieldsets in their order, each with the names of the type editors inside. */
function fieldsets(): Array<[string, string[]]> {
    return screen.getAllByTestId("fieldset").map((fieldset) => [
        fieldset.getAttribute("data-label") ?? "",
        Array.from(fieldset.querySelectorAll("[data-editor]")).map((editor) => editor.getAttribute("data-editor") ?? ""),
    ]);
}

function editors(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>("[data-editor]"));
}

/** The action lists in their order. The first one is the list of the view actions. */
function actionLists(): PrintedActionsList[] {
    return screen.getAllByTestId("actions-list").map((list) => JSON.parse(list.getAttribute("data-props") ?? "{}") as PrintedActionsList);
}

/** The fieldset every action list sits in. */
function actionListFieldsets(): string[] {
    return screen.getAllByTestId("actions-list").map((list) => list.closest("[data-testid=fieldset]")?.getAttribute("data-label") ?? "");
}

/** The kit Switch of this label (a `role="switch"` element). */
function switchOf(label: string): HTMLElement | null {
    return screen.queryByRole("switch", { name: label });
}

function isOn(label: string): boolean {
    const input = switchOf(label);
    if (!input) throw new Error(`The switch "${label}" is not there.`);
    return input.getAttribute("aria-checked") === "true";
}

/** Whether a switch is on, or "absent" when the sidebar does not show it. */
function onOrAbsent(label: string): boolean | "absent" {
    return switchOf(label) ? isOn(label) : "absent";
}

function displayOptions(): DisplayOptions {
    const header = switchOf("Header");
    const limit = screen.queryByLabelText("Limit (records to load)") as HTMLInputElement | null;
    return {
        filterBar: isOn("Filter bar"),
        sorting: onOrAbsent("Sorting"),
        pagination: onOrAbsent("Pagination"),
        bulkOperations: isOn("Bulk operations"),
        header: header ? header.getAttribute("aria-checked") === "true" : "absent",
        defaultSort: screen.queryByTestId("default-sort")?.textContent ?? "absent",
        limit: limit ? limit.value : "absent",
    };
}

/** What the list of the view actions prints. It is the same for every view type. */
const VIEW_ACTIONS_LIST: PrintedActionsList = {
    title: "(default)",
    subtitle: "(default)",
    suggestedActionKind: "(default)",
    actions: [VIEW_ACTION_HID],
    bundle: BUNDLE_HID,
    entityHid: ENTITY_HID,
    parentMenuHid: NAV_MENU_HID,
    menus: [NAV_MENU_HID],
};

/** What the action list of a view type prints. */
function typeActionsList(kind: Kind): PrintedActionsList {
    return {
        title: EXPECTED[kind].actionsTitle,
        subtitle: EXPECTED[kind].actionsSubtitle,
        suggestedActionKind: "edit",
        actions: TYPE_ACTION_HIDS[kind],
        bundle: BUNDLE_HID,
        entityHid: ENTITY_HID,
        parentMenuHid: NAV_MENU_HID,
        menus: [NAV_MENU_HID],
    };
}

beforeEach(() => {
    CONFIG["/menus"] = [NAV_MENU];
});

afterEach(() => {
    cleanup();
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
});

describe("ViewSidebar per view type", () => {
    describe.each(KINDS)("a %s view", (kind) => {
        const expected = EXPECTED[kind];

        it("shows the label of the view type", () => {
            renderSidebar(viewOf(viewTypeOf(kind)));

            expect(kindLabel()).toBe(expected.label);
        });

        it("shows the editors of the view type in their fieldsets, above the common fieldsets", () => {
            renderSidebar(viewOf(viewTypeOf(kind)));

            expect(fieldsets()).toEqual([...expected.fieldsets, ...COMMON_FIELDSETS]);
        });

        it("hands the view to every editor and sends an editor change up as the new view type", () => {
            const view = viewOf(viewTypeOf(kind));
            const { onViewTypeChange } = renderSidebar(view);

            const shown = editors();
            expect(shown.length).toBe(expected.fieldsets.flatMap(([, names]) => names).length);
            for (const editor of shown) {
                expect(editor.getAttribute("data-view-hid")).toBe(VIEW_HID);
                expect(editor.getAttribute("data-view-type")).toBe(JSON.stringify(view.viewType));
                onViewTypeChange.mockClear();
                fireEvent.click(editor);
                expect(onViewTypeChange).toHaveBeenCalledTimes(1);
                expect(onViewTypeChange).toHaveBeenCalledWith(EDITOR_CHANGE);
            }
        });

        it("shows the view actions and then the action list of the view type with the stored hids", () => {
            renderSidebar(viewOf(viewTypeOf(kind)));

            expect(actionLists()).toEqual([VIEW_ACTIONS_LIST, typeActionsList(kind)]);
            expect(actionListFieldsets()).toEqual(["Menu", "Menu"]);
        });

        it("shows an empty action list when the view type stores no actions", () => {
            const { [expected.actionsKey]: _dropped, ...withoutActions } = TYPE_CONFIGS[kind];
            renderSidebar(viewOf({ [kind]: withoutActions } as IView["viewType"]));

            expect(actionLists()).toEqual([VIEW_ACTIONS_LIST, { ...typeActionsList(kind), actions: [] }]);
        });

        it("writes a changed action list under the key of the view type and keeps the rest", () => {
            const { onViewTypeChange, onActionsChange } = renderSidebar(viewOf(viewTypeOf(kind)));

            fireEvent.click(screen.getAllByTestId("actions-list")[1]);

            expect(onViewTypeChange).toHaveBeenCalledTimes(1);
            expect(onViewTypeChange).toHaveBeenCalledWith({
                [kind]: { ...TYPE_CONFIGS[kind], [expected.actionsKey]: [PICKED_ACTION_HID] },
            });
            expect(onActionsChange).not.toHaveBeenCalled();
        });

        it("writes changed view actions to the view and not to the view type", () => {
            const { onViewTypeChange, onActionsChange } = renderSidebar(viewOf(viewTypeOf(kind)));

            fireEvent.click(screen.getAllByTestId("actions-list")[0]);

            expect(onActionsChange).toHaveBeenCalledTimes(1);
            expect(onActionsChange).toHaveBeenCalledWith([PICKED_ACTION_HID]);
            expect(onViewTypeChange).not.toHaveBeenCalled();
        });

        it("reads the block settings of the view type", () => {
            renderSidebar(viewOf(viewTypeOf(kind)));

            expect(displayOptions()).toEqual(expected.displayOptions);
        });

        it("shows every display option as on when the view type has no settings", () => {
            const { settings: _dropped, ...withoutSettings } = TYPE_CONFIGS[kind];
            renderSidebar(viewOf({ [kind]: withoutSettings } as IView["viewType"]));

            const hidden = kind === "planner" ? { sorting: "absent", pagination: "absent" } as const : {};
            expect(displayOptions()).toEqual({ ...ALL_ON, header: kind === "table" ? true : "absent", ...hidden });
        });

        it("sends a switched setting up together with the other settings of the view type", () => {
            const { onSettingsChange, onViewTypeChange } = renderSidebar(viewOf(viewTypeOf(kind)));

            fireEvent.click(screen.getByRole("switch", { name: "Filter bar" }));

            expect(onSettingsChange).toHaveBeenCalledTimes(1);
            expect(onSettingsChange).toHaveBeenCalledWith(expected.settingsAfterFilterClick);
            expect(onViewTypeChange).not.toHaveBeenCalled();
        });
    });

    describe("the header switch", () => {
        it("is there for a table and writes hideHeader", () => {
            const { onSettingsChange } = renderSidebar(viewOf(viewTypeOf("table")));

            fireEvent.click(screen.getByRole("switch", { name: "Header" }));

            expect(onSettingsChange).toHaveBeenCalledWith({ disableFilter: true, hideHeader: false });
        });

        it.each(KINDS.filter((kind) => kind !== "table"))("is not there for a %s view, also when its settings hold hideHeader", (kind) => {
            const config = { ...TYPE_CONFIGS[kind], settings: { hideHeader: true } };
            renderSidebar(viewOf({ [kind]: config } as IView["viewType"]));

            expect(switchOf("Header")).toBeNull();
        });
    });

    describe("the shared switches a view type hides", () => {
        it("shows no sorting, no pagination, no default sort and no limit for a planner, also when its settings switch them off", () => {
            const config = { ...TYPE_CONFIGS.planner, settings: { disableSorting: true, disablePagination: true } };
            renderSidebar(viewOf({ planner: config } as IView["viewType"]));

            expect(displayOptions()).toEqual({ ...ALL_ON, sorting: "absent", pagination: "absent" });
        });

        it("names only the switches it shows in the text of the display options", () => {
            renderSidebar(viewOf(viewTypeOf("planner")));

            expect(screen.queryByText("Toggle the filter bar, sorting, pagination and bulk operations.")).toBeNull();
            expect(screen.getByText("Toggle the filter bar and bulk operations.")).toBeTruthy();
        });

        it.each(KINDS.filter((kind) => kind !== "planner"))("keeps the text of all switches for a %s view", (kind) => {
            renderSidebar(viewOf(viewTypeOf(kind)));

            expect(screen.getByText("Toggle the filter bar, sorting, pagination and bulk operations.")).toBeTruthy();
        });

        // No view type of today hides the filter bar or the bulk operations, so the test lends the
        // mark to the table for the time of one test.
        it("hides the filter bar and the bulk operations of a type that lists them and names no switch in the text", () => {
            const table = VIEW_TYPE_DESIGNERS.table;
            table.hiddenSharedSwitches = ["disableFilter", "disableBulkOperations"];
            try {
                renderSidebar(viewOf(viewTypeOf("table")));

                expect(switchOf("Filter bar")).toBeNull();
                expect(switchOf("Bulk operations")).toBeNull();
                expect(switchOf("Sorting")).not.toBeNull();
                expect(switchOf("Pagination")).not.toBeNull();
                expect(screen.getByText("Toggle the options of this view type.")).toBeTruthy();
            } finally {
                delete table.hiddenSharedSwitches;
            }
        });
    });

    describe.each([
        ["an empty view type", {} as IView["viewType"]],
        ["no view type at all", undefined as unknown as IView["viewType"]],
    ])("a view with %s", (_name, viewType) => {
        it("shows the label None", () => {
            renderSidebar(viewOf(viewType));

            expect(kindLabel()).toBe("None");
        });

        it("shows no editor of a view type, only the common fieldsets", () => {
            renderSidebar(viewOf(viewType));

            expect(fieldsets()).toEqual(COMMON_FIELDSETS);
            expect(editors()).toEqual([]);
        });

        it("shows only the list of the view actions", () => {
            renderSidebar(viewOf(viewType));

            expect(actionLists()).toEqual([VIEW_ACTIONS_LIST]);
        });

        it("shows every display option as on and has no header switch", () => {
            renderSidebar(viewOf(viewType));

            expect(displayOptions()).toEqual(ALL_ON);
        });

        it("sends a switched setting up alone", () => {
            const { onSettingsChange } = renderSidebar(viewOf(viewType));

            fireEvent.click(screen.getByRole("switch", { name: "Sorting" }));

            expect(onSettingsChange).toHaveBeenCalledTimes(1);
            expect(onSettingsChange).toHaveBeenCalledWith({ disableSorting: true });
        });
    });

    // The designer stores one view type per view. A yml written by hand can hold more.
    // Today the order table, kanban, cardList, listDetail, planner decides, not the order of the keys.
    describe.each<[Kind, Kind[]]>([
        ["table", ["listDetail", "cardList", "kanban", "table"]],
        ["kanban", ["listDetail", "cardList", "kanban"]],
        ["cardList", ["listDetail", "cardList"]],
        ["listDetail", ["planner", "listDetail"]],
    ])("a view with more than one view type where %s wins", (winner, kinds) => {
        const expected = EXPECTED[winner];

        it("shows label, editors, actions and settings of the winner only", () => {
            renderSidebar(viewOf(viewTypeOf(...kinds)));

            expect(kindLabel()).toBe(expected.label);
            expect(fieldsets()).toEqual([...expected.fieldsets, ...COMMON_FIELDSETS]);
            expect(actionLists()).toEqual([VIEW_ACTIONS_LIST, typeActionsList(winner)]);
            expect(displayOptions()).toEqual(expected.displayOptions);
        });

        it("writes a changed action list to the winner and keeps the other view types", () => {
            const { onViewTypeChange } = renderSidebar(viewOf(viewTypeOf(...kinds)));

            fireEvent.click(screen.getAllByTestId("actions-list")[1]);

            expect(onViewTypeChange).toHaveBeenCalledTimes(1);
            expect(onViewTypeChange).toHaveBeenCalledWith({
                ...viewTypeOf(...kinds),
                [winner]: { ...TYPE_CONFIGS[winner], [expected.actionsKey]: [PICKED_ACTION_HID] },
            });
        });
    });
});
