import type { IEntity, IValues, IView, IViewTableBlockSettings } from "herp-types";
import { useEffect, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DesignerSave, useChanges } from "../_shared/save/DesignerSave";
import type { ChangeOp, DesignerChange, ResourceType } from "../_shared/save/references";
import { ViewDesignerInner } from "./ViewDesignerInner";

/**
 * @file Pins what the view designer does per view type (table, kanban, card list, list and
 * detail, planner) and for a view without a type. It checks how the designer finds the type of a view,
 * which start shape a view gets when a tile is chosen, and where changed block settings land.
 * The tests click the real tiles and read the edited view and the pending changes.
 */

type Kind = "table" | "kanban" | "cardList" | "listDetail" | "planner";

const KINDS: Kind[] = ["table", "kanban", "cardList", "listDetail", "planner"];

/** The text on the tile of each view type. */
const TILE: Record<Kind, string> = {
    table: "Table",
    kanban: "Kanban",
    cardList: "Card List",
    listDetail: "List and detail",
    planner: "Planner",
};

const VIEW_HID = "View.6130d1c90fe8d5d65f214e01";
const BUNDLE_HID = "Bundle.6130d1c90fe8d5d65f214e02";
const ENTITY_HID = "Entity.6130d1c90fe8d5d65f214e03";
const TITLE_FIELD_HID = "Field.6130d1c90fe8d5d65f214e04";
const COLUMN_FIELD_HID = "Field.6130d1c90fe8d5d65f214e05";
const WEIGHT_FIELD_HID = "Field.6130d1c90fe8d5d65f214e06";
const DISPLAY_HID = "Display.6130d1c90fe8d5d65f214e07";
const FORM_HID = "Form.6130d1c90fe8d5d65f214e08";
const MENU_HID = "Menu.6130d1c90fe8d5d65f214e09";
const DAY_FIELD_HID = "Field__dateOnly.6b0537caa39c1ab530158379";
const RANK_FIELD_HID = "Field__number.6b0537caa2e98a66358dc8f2";

const { SEEN, NEXT_SETTINGS } = vi.hoisted(() => ({
    SEEN: {
        sidebarView: undefined as IView | undefined,
        previewView: undefined as IView | undefined,
        previewMounts: 0,
        changes: [] as DesignerChange[],
    },
    NEXT_SETTINGS: { disableFilter: true, hideHeader: true } as IViewTableBlockSettings,
}));

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// The page frame is not part of the test. The stubs only pass the content through.
vi.mock("../../../../ui/section/Section", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../../../../ui/section/SectionHeader", () => ({ default: () => null }));
vi.mock("../../../../ui/section/SectionContent", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../../../../ui/SidebarRight", () => ({
    default: ({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) => <>{sidebar}{children}</>,
}));
vi.mock("../_shared/history/DesignerHistoryButtons", () => ({ DesignerHistoryButtons: () => null }));
vi.mock("../_shared/save/DesignerSaveModal", () => ({ default: () => null }));
vi.mock("../../../../app/dataContext/DataContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../../app/dataContext/DataContext")>()),
    DataContextProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// The real modal needs the modal root of the app. This one shows its content while it is open.
vi.mock("../../../../app/modal/Modal", () => {
    const Modal = ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null);
    return { Modal, default: Modal };
});

// The sidebar stub keeps the view it gets. Its two buttons open the tile chooser and change the block settings.
vi.mock("./ViewSidebar", () => ({
    default: ({ view, onChangeViewType, onSettingsChange }: {
        view: IView;
        onChangeViewType: () => void;
        onSettingsChange: (next: IViewTableBlockSettings) => void;
    }) => {
        SEEN.sidebarView = view;
        return (
            <div>
                <button data-testid="open-chooser" onClick={onChangeViewType} />
                <button data-testid="change-settings" onClick={() => onSettingsChange(NEXT_SETTINGS)} />
            </div>
        );
    },
}));

// The preview stub keeps the view it gets and counts how often it is mounted.
vi.mock("./ViewPreview", () => ({
    ViewPreview: ({ view }: { view: IView }) => {
        SEEN.previewView = view;
        useEffect(() => {
            SEEN.previewMounts += 1;
        }, []);
        return <div data-testid="view-preview" />;
    },
}));

const TITLE_FIELD = { _hid: TITLE_FIELD_HID, type: "field", fieldType: "string", bundle: BUNDLE_HID, name: "title", label: "Title" };

function entityOf(extraFields: Record<string, unknown> = {}): IEntity {
    return {
        _hid: ENTITY_HID,
        type: "entity",
        bundle: BUNDLE_HID,
        name: "task",
        label: "Task",
        fields: { title: TITLE_FIELD, ...extraFields },
    } as unknown as IEntity;
}

function viewOf(viewType: Record<string, unknown> | undefined, overrides: Partial<IView> = {}): IView {
    return {
        _hid: VIEW_HID,
        type: "view",
        bundle: BUNDLE_HID,
        name: "tasks",
        label: "Tasks",
        entity: entityOf(),
        viewType,
        ...overrides,
    } as unknown as IView;
}

/** A saved configuration of each view type, with its references as hids like the designer holds them. */
const LOADED: Record<Kind, Record<string, unknown>> = {
    table: {
        columns: [{ field: TITLE_FIELD_HID, sortable: true }],
        rowActions: [MENU_HID],
        settings: { disableSorting: true },
    },
    kanban: {
        columns: COLUMN_FIELD_HID,
        weight: WEIGHT_FIELD_HID,
        cardDisplay: DISPLAY_HID,
        editForm: FORM_HID,
        itemActions: [MENU_HID],
        settings: { disableSorting: true },
    },
    cardList: {
        display: DISPLAY_HID,
        columnsCount: 3,
        itemActions: [MENU_HID],
        settings: { disableSorting: true },
    },
    listDetail: {
        display: DISPLAY_HID,
        detailAction: MENU_HID,
        itemActions: [MENU_HID],
        settings: { disableSorting: true },
    },
    planner: {
        dateField: DAY_FIELD_HID,
        rankField: RANK_FIELD_HID,
        cardDisplay: DISPLAY_HID,
        editForm: FORM_HID,
        itemActions: [MENU_HID],
        settings: { disableSorting: true },
    },
};

/** The start shape of the view types that need no new fields. */
const SEED: Record<Exclude<Kind, "kanban">, Record<string, unknown>> = {
    table: { table: { columns: [], settings: {} } },
    cardList: { cardList: { columnsCount: 4, settings: {} } },
    listDetail: { listDetail: { settings: {} } },
    planner: { planner: { settings: {} } },
};

const TEMP_FIELD_HID = /^__tmp_field_/;

function columnFieldDoc(name: string, hid: unknown): Record<string, unknown> {
    return {
        _hid: hid,
        type: "field",
        fieldType: "enumeration",
        bundle: BUNDLE_HID,
        name,
        label: "Column",
        optional: false,
        defaultValue: "todo",
        items: { todo: "To do", doing: "In progress", done: "Done" },
    };
}

function weightFieldDoc(name: string, hid: unknown): Record<string, unknown> {
    return {
        _hid: hid,
        type: "field",
        fieldType: "number",
        bundle: BUNDLE_HID,
        name,
        label: "Weight",
        optional: false,
        defaultValue: `{{index(${name})}}`,
        unique: true,
    };
}

function ChangesProbe() {
    SEEN.changes = useChanges();
    return null;
}

function renderDesigner(view: IView) {
    render(
        <DesignerSave dryRun>
            <ViewDesignerInner view={view} />
            <ChangesProbe />
        </DesignerSave>,
    );
}

/** Clicks the tile of a view type. It opens the chooser first when the tiles are not on the page. */
function chooseTile(kind: Kind) {
    if (!screen.queryByText(TILE[kind])) fireEvent.click(screen.getByTestId("open-chooser"));
    const tile = screen.getByText(TILE[kind]).closest("button");
    if (!tile) throw new Error(`The tile ${TILE[kind]} is not a button`);
    fireEvent.click(tile);
}

function changeSettings() {
    fireEvent.click(screen.getByTestId("change-settings"));
}

function opsOf(type: ResourceType): ChangeOp[] {
    return SEEN.changes.filter((change) => change.type === type).map((change) => change.op);
}

/** The data of the one pending `view:update`, or undefined when no view change is pending. */
function viewUpdateData(): IValues | undefined {
    const ops = opsOf("view");
    expect(ops.length).toBeLessThanOrEqual(1);
    const op = ops[0];
    if (!op) return undefined;
    expect(op).toMatchObject({ kind: "update", hid: VIEW_HID });
    return op.kind === "update" ? op.data as IValues : undefined;
}

/** The pending `field:create` of the field with this name. */
function fieldCreate(name: string): { tempHid: string; data: Record<string, unknown> } {
    const op = opsOf("field").find((candidate) => candidate.kind === "create" && (candidate.data as { name?: string }).name === name);
    if (!op || op.kind !== "create") throw new Error(`No field:create for ${name}`);
    return { tempHid: op.tempHid, data: op.data as Record<string, unknown> };
}

function editedViewType(): Record<string, unknown> | undefined {
    return SEEN.sidebarView?.viewType as Record<string, unknown> | undefined;
}

afterEach(() => {
    cleanup();
    SEEN.sidebarView = undefined;
    SEEN.previewView = undefined;
    SEEN.previewMounts = 0;
    SEEN.changes = [];
});

describe("ViewDesignerInner finds the view type of the view", () => {
    it.each(KINDS)("shows the preview for a %s view and does nothing when its own tile is chosen again", (kind) => {
        const loaded = viewOf({ [kind]: LOADED[kind] });
        renderDesigner(loaded);

        expect(screen.queryByTestId("view-preview")).not.toBeNull();
        // The tiles are only in the chooser, not on the page.
        for (const other of KINDS) expect(screen.queryByText(TILE[other])).toBeNull();

        chooseTile(kind);

        expect(SEEN.changes).toEqual([]);
        expect(SEEN.sidebarView?.viewType).toBe(loaded.viewType);
        expect(SEEN.previewView?.viewType).toBe(loaded.viewType);
        expect(SEEN.previewMounts).toBe(1);
        // The chooser closes after the click.
        expect(screen.queryByText(TILE[kind])).toBeNull();
    });

    it.each<[string, Record<string, unknown> | undefined]>([
        ["no viewType", undefined],
        ["an empty viewType", {}],
    ])("shows every tile and no preview for a view with %s", (_label, viewType) => {
        renderDesigner(viewOf(viewType));

        expect(screen.queryByTestId("view-preview")).toBeNull();
        expect(SEEN.previewMounts).toBe(0);
        for (const kind of KINDS) expect(screen.queryByText(TILE[kind])).not.toBeNull();
        expect(SEEN.changes).toEqual([]);
    });

    // A view should hold one view type. When it holds two, the designer has a fixed order today.
    // The order of the keys in the object does not matter.
    it.each<[Kind, Kind]>([
        ["table", "kanban"],
        ["kanban", "cardList"],
        ["cardList", "listDetail"],
        ["listDetail", "planner"],
    ])("takes %s before %s when the view holds both", (winner, loser) => {
        const loaded = viewOf({ [loser]: LOADED[loser], [winner]: LOADED[winner] });
        renderDesigner(loaded);

        expect(screen.queryByTestId("view-preview")).not.toBeNull();

        chooseTile(winner);
        expect(SEEN.changes).toEqual([]);
        expect(SEEN.sidebarView?.viewType).toBe(loaded.viewType);

        chooseTile(loser);
        expect(Object.keys(editedViewType() ?? {})).toEqual([loser]);
        expect(SEEN.sidebarView?.viewType).not.toBe(loaded.viewType);
    });
});

describe("ViewDesignerInner start shape after a tile is chosen", () => {
    it.each<Exclude<Kind, "kanban">>(["table", "cardList", "listDetail", "planner"])("gives a new view the start shape of %s and creates nothing else", (kind) => {
        const loaded = viewOf(undefined);
        renderDesigner(loaded);

        chooseTile(kind);

        expect(editedViewType()).toStrictEqual(SEED[kind]);
        expect(SEEN.previewView?.viewType).toStrictEqual(SEED[kind]);
        expect(SEEN.sidebarView?.entity).toBe(loaded.entity);
        // The preview replaces the tiles.
        expect(screen.queryByTestId("view-preview")).not.toBeNull();
        expect(screen.queryByText(TILE[kind])).toBeNull();
        // Only the view changes. No field and no entity change is pending.
        expect(SEEN.changes).toHaveLength(1);
        expect(viewUpdateData()).toEqual({ ...loaded, entity: ENTITY_HID, viewType: SEED[kind] });
    });

    it("gives a new kanban view a column field and a weight field named after the view", () => {
        const loaded = viewOf(undefined);
        renderDesigner(loaded);

        chooseTile("kanban");

        const columns = fieldCreate("tasksColumn");
        const weight = fieldCreate("tasksWeight");
        expect(opsOf("field")).toHaveLength(2);
        expect(columns.tempHid).toMatch(TEMP_FIELD_HID);
        expect(weight.tempHid).toMatch(TEMP_FIELD_HID);
        expect(columns.tempHid).not.toBe(weight.tempHid);
        expect(columns.data).toStrictEqual(columnFieldDoc("tasksColumn", columns.tempHid));
        expect(weight.data).toStrictEqual(weightFieldDoc("tasksWeight", weight.tempHid));

        // The view type holds the two new fields and nothing else. It has no settings yet.
        expect(editedViewType()).toStrictEqual({ kanban: { columns: columns.data, weight: weight.data } });
        expect(SEEN.previewView?.viewType).toStrictEqual({ kanban: { columns: columns.data, weight: weight.data } });

        // The entity copy of the edited view gets the two fields behind its own fields.
        const nextEntity = { ...loaded.entity, fields: { title: TITLE_FIELD, tasksColumn: columns.data, tasksWeight: weight.data } };
        expect(SEEN.sidebarView?.entity).toStrictEqual(nextEntity);
        expect(Object.keys(SEEN.sidebarView?.entity.fields ?? {})).toEqual(["title", "tasksColumn", "tasksWeight"]);
        expect(Object.keys(loaded.entity.fields)).toEqual(["title"]);
        expect(opsOf("entity")).toStrictEqual([{ kind: "update", hid: ENTITY_HID, data: nextEntity }]);

        // The view change holds the new fields by their temporary hids.
        expect(viewUpdateData()).toEqual({
            ...loaded,
            entity: ENTITY_HID,
            viewType: { kanban: { columns: columns.tempHid, weight: weight.tempHid } },
        });
        expect(SEEN.changes).toHaveLength(4);
        expect(screen.queryByTestId("view-preview")).not.toBeNull();
    });

    it("names the kanban fields kanbanColumn and kanbanWeight when the view has no name", () => {
        renderDesigner(viewOf(undefined, { name: "" }));

        chooseTile("kanban");

        const columns = fieldCreate("kanbanColumn");
        const weight = fieldCreate("kanbanWeight");
        expect(columns.data).toStrictEqual(columnFieldDoc("kanbanColumn", columns.tempHid));
        expect(weight.data).toStrictEqual(weightFieldDoc("kanbanWeight", weight.tempHid));
        expect(Object.keys(SEEN.sidebarView?.entity.fields ?? {})).toEqual(["title", "kanbanColumn", "kanbanWeight"]);
    });

    it("takes the kanban fields the entity already has and creates no field", () => {
        const existingColumns = columnFieldDoc("tasksColumn", COLUMN_FIELD_HID);
        const existingWeight = weightFieldDoc("tasksWeight", WEIGHT_FIELD_HID);
        const loaded = viewOf(undefined, { entity: entityOf({ tasksColumn: existingColumns, tasksWeight: existingWeight }) });
        renderDesigner(loaded);

        chooseTile("kanban");

        expect(opsOf("field")).toEqual([]);
        expect(opsOf("entity")).toEqual([]);
        expect(SEEN.sidebarView?.entity).toBe(loaded.entity);
        const kanban = editedViewType()?.kanban as Record<string, unknown>;
        expect(Object.keys(kanban)).toEqual(["columns", "weight"]);
        expect(kanban.columns).toBe(existingColumns);
        expect(kanban.weight).toBe(existingWeight);
        expect(viewUpdateData()?.viewType).toEqual({ kanban: { columns: COLUMN_FIELD_HID, weight: WEIGHT_FIELD_HID } });
        expect(SEEN.changes).toHaveLength(1);
    });

    it("creates only the kanban field that is missing on the entity", () => {
        const existingColumns = columnFieldDoc("tasksColumn", COLUMN_FIELD_HID);
        const loaded = viewOf(undefined, { entity: entityOf({ tasksColumn: existingColumns }) });
        renderDesigner(loaded);

        chooseTile("kanban");

        const weight = fieldCreate("tasksWeight");
        expect(opsOf("field")).toHaveLength(1);
        expect(weight.data).toStrictEqual(weightFieldDoc("tasksWeight", weight.tempHid));

        // The field with the real hid stays. The new one comes behind it.
        const kanban = editedViewType()?.kanban as Record<string, unknown>;
        expect(kanban.columns).toBe(existingColumns);
        expect(kanban.weight).toStrictEqual(weight.data);
        const nextEntity = { ...loaded.entity, fields: { title: TITLE_FIELD, tasksColumn: existingColumns, tasksWeight: weight.data } };
        expect(SEEN.sidebarView?.entity).toStrictEqual(nextEntity);
        expect(opsOf("entity")).toStrictEqual([{ kind: "update", hid: ENTITY_HID, data: nextEntity }]);
        expect(viewUpdateData()?.viewType).toEqual({ kanban: { columns: COLUMN_FIELD_HID, weight: weight.tempHid } });
    });

    it.each<[Kind, Kind]>([
        ["table", "kanban"],
        ["kanban", "cardList"],
        ["cardList", "listDetail"],
        ["listDetail", "table"],
        ["listDetail", "planner"],
        ["planner", "kanban"],
    ])("replaces the whole %s configuration when the %s tile is chosen", (from, to) => {
        renderDesigner(viewOf({ [from]: LOADED[from] }));

        chooseTile(to);

        expect(Object.keys(editedViewType() ?? {})).toEqual([to]);
        if (to === "kanban") {
            expect(Object.keys(editedViewType()?.kanban as Record<string, unknown>)).toEqual(["columns", "weight"]);
        } else {
            expect(editedViewType()).toStrictEqual(SEED[to]);
        }
        expect(Object.keys(viewUpdateData()?.viewType as Record<string, unknown>)).toEqual([to]);
        // The preview is mounted new for the new view type.
        expect(SEEN.previewMounts).toBe(2);
    });
});

describe("ViewDesignerInner block settings", () => {
    it.each(KINDS)("writes changed block settings into %s and keeps the rest of its configuration", (kind) => {
        const loaded = viewOf({ [kind]: LOADED[kind] });
        renderDesigner(loaded);

        changeSettings();

        const expected = { [kind]: { ...LOADED[kind], settings: NEXT_SETTINGS } };
        expect(editedViewType()).toStrictEqual(expected);
        expect(SEEN.previewView?.viewType).toStrictEqual(expected);
        expect(viewUpdateData()).toEqual({ ...loaded, entity: ENTITY_HID, viewType: expected });
        expect(SEEN.changes).toHaveLength(1);
        // The loaded view is not touched.
        expect(loaded.viewType).toEqual({ [kind]: LOADED[kind] });
        expect(LOADED[kind].settings).toEqual({ disableSorting: true });
    });

    it("writes the settings nowhere when the view has no view type", () => {
        renderDesigner(viewOf(undefined));

        changeSettings();

        expect(editedViewType()).toStrictEqual({});
        expect(viewUpdateData()?.viewType).toStrictEqual({});
        expect(screen.queryByTestId("view-preview")).toBeNull();
    });

    it.each<Exclude<Kind, "kanban">>(["table", "cardList", "listDetail", "planner"])("writes the settings into the %s start shape after its tile was chosen", (kind) => {
        const from: Kind = kind === "table" ? "kanban" : "table";
        renderDesigner(viewOf({ [from]: LOADED[from] }));

        chooseTile(kind);
        changeSettings();

        const seeded = SEED[kind][kind] as Record<string, unknown>;
        expect(editedViewType()).toStrictEqual({ [kind]: { ...seeded, settings: NEXT_SETTINGS } });
        expect(viewUpdateData()?.viewType).toEqual({ [kind]: { ...seeded, settings: NEXT_SETTINGS } });
    });

    it("writes the settings into the kanban start shape after its tile was chosen", () => {
        renderDesigner(viewOf({ table: LOADED.table }));

        chooseTile("kanban");
        const columns = fieldCreate("tasksColumn");
        const weight = fieldCreate("tasksWeight");
        changeSettings();

        expect(editedViewType()).toStrictEqual({ kanban: { columns: columns.data, weight: weight.data, settings: NEXT_SETTINGS } });
        expect(viewUpdateData()?.viewType).toEqual({ kanban: { columns: columns.tempHid, weight: weight.tempHid, settings: NEXT_SETTINGS } });
    });

    // A view should hold one view type. When it holds two, both get the settings today.
    it("writes the settings into every view type the view holds", () => {
        renderDesigner(viewOf({ cardList: LOADED.cardList, table: LOADED.table }));

        changeSettings();

        expect(editedViewType()).toStrictEqual({
            cardList: { ...LOADED.cardList, settings: NEXT_SETTINGS },
            table: { ...LOADED.table, settings: NEXT_SETTINGS },
        });
    });
});
