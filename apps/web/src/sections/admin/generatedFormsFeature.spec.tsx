import type { ReactNode } from "react";
import type { IField, ISchema, LayoutField } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import MenuDesignerSidebarMenuEdit from "./designer/menus/MenuDesignerSidebarMenuEdit";
import MenuDesignerSidebarPersonaEdit from "./designer/menus/MenuDesignerSidebarPersonaEdit";
import DashboardCreateForm from "./designer/dashboards/DashboardCreateForm";
import TimelineCreateForm from "./designer/timelines/TimelineCreateForm";
import AssetTypeForm from "./assetTypes/AssetTypeForm";

/**
 * @file Spec of the five admin forms that show every field of a config schema: the menu and the
 * persona sidebar of the menu designer, the create forms of a dashboard and a timeline, and the
 * asset type form. Each one hands its Form a schema without the key `feature`, so a user gets no
 * input for it. Each one still hides what it hid before and leaves the loaded schema whole. The
 * three forms that open without values keep one schema object over a re-render.
 */

/** What a form under test handed to its Form. */
interface CapturedForm { name: string; schema: ISchema; layouts?: LayoutField }

const { FORMS, CONFIG, STATE, ADMIN } = vi.hoisted(() => ({
    FORMS: [] as Array<CapturedForm>,
    CONFIG: {} as Record<string, unknown>,
    STATE: { current: {} as Record<string, unknown> },
    ADMIN: { current: undefined as { entity?: { _hid: string; bundle: string } } | undefined },
}));

// The Form is not under test. It only records the schema and the layout it gets.
vi.mock("../../components/forms/Form", () => ({
    default: (props: CapturedForm) => {
        FORMS.push({ name: props.name, schema: props.schema, layouts: props.layouts });
        return null;
    },
}));
vi.mock("../../utils/useConfiguration", () => ({
    default: (path?: string) => ({ data: path ? CONFIG[path] : undefined, isLoading: false, remove: () => undefined }),
}));
vi.mock("../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../../ui/section/Section", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../../ui/section/SectionHeader", () => ({ default: () => null }));
vi.mock("../../ui/section/SectionContent", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("../../app/tabs/useTabNavigate", () => ({ default: () => ({ go: () => undefined, backOne: () => undefined }) }));
vi.mock("./adminMenuItems", () => ({ getAdminMenu: () => ({}) }));
vi.mock("../../Initializer", () => ({ queryClient: { invalidateQueries: () => undefined } }));
vi.mock("../../Config", () => ({ default: { backend_uri: "" } }));
vi.mock("../../app/dataContext/DataContext", () => ({
    useDataContextById: (key: string) => (key === "admin" ? ADMIN.current : undefined),
}));
vi.mock("../../components/systemLogMessages/SystemLogMessagesContext", () => ({
    useSystemLogMessage: () => ({ addMessage: () => undefined }),
}));
vi.mock("./assetTypes/AssetTypeFieldsOverview", () => ({ default: () => null }));
vi.mock("./designer/menus/MenuDesignerContext", () => ({
    useMenuDesignerState: () => STATE.current,
    useMenuDesignerDispatch: () => () => undefined,
}));

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
// The hid of the system field `feature`, as a schema endpoint sends it.
const FEATURE_FIELD_HID = "Field__reference.6b0cb7e15bde0e73cde5740b";
// From `herp-cli hid`: one per field of a fixture schema, then a menu, a persona and an entity.
const HEX = [
    "6b0ce543e185f2e34bed127d", "6b0ce543ab236770158ae855", "6b0ce5434545ac66b8040616", "6b0ce543d9c314e8a8928c83",
    "6b0ce544c1245443cb6ca33a", "6b0ce544c9161a60ff0b2a1c", "6b0ce54448a69ab656321551", "6b0ce544c75aee4a7cbcbe5d",
    "6b0ce544e1017be41012f968", "6b0ce5448afc0a7f421b7f33", "6b0ce54546fd02c0a1f0f677",
];
const MENU_HID = "Menu.6b0ce5452850c91d5e343d69";
const PERSONA_HID = "Persona.6b0ce5454f4cf9a65d3cd669";
const ENTITY_HID = "Entity.6b0ce545efe45693ef34372d";

const FEATURE: IField = {
    _hid: FEATURE_FIELD_HID, type: "field", bundle: SYSTEM_BUNDLE, name: "feature", label: "Feature",
    fieldType: "reference", optional: true, protected: true, reference: { type: "Feature" },
};

/** A config schema as its endpoint sends it: the named string fields, and `feature` right after `bundle`. */
function schemaOf(names: Array<string>): ISchema {
    const schema: ISchema = {};
    names.forEach((name, index) => {
        schema[name] = { _hid: `Field__string.${HEX[index]}`, type: "field", bundle: SYSTEM_BUNDLE, name, label: name, fieldType: "string" };
        if (name === "bundle") {
            schema.feature = FEATURE;
        }
    });
    return schema;
}

/** Every render of the form with this name, in order. */
const formsNamed = (name: string): Array<CapturedForm> => FORMS.filter((form) => form.name === name);

/** The last render of the form with this name. */
function lastForm(name: string): CapturedForm {
    const forms = formsNamed(name);
    expect(forms.length).toBeGreaterThan(0);
    return forms[forms.length - 1];
}

/** The hid of the field each slot of a layout places, for the slots with this id. A slot that places no field gives "". */
function fieldsPlacedIn(layouts: LayoutField | undefined, slotId?: string): Array<string> {
    const slots = layouts?.[0]?.slots ?? [];
    return slots
        .filter((slot) => slotId === undefined || slot.slotId === slotId)
        .map((slot) => String(("field" in slot.element ? slot.element.field?.fieldReference : undefined) ?? ""));
}

afterEach(() => {
    FORMS.length = 0;
    for (const key of Object.keys(CONFIG)) {
        delete CONFIG[key];
    }
    STATE.current = {};
    ADMIN.current = undefined;
});

describe("the admin forms that show every field of a config schema hide `feature`", () => {
    it("menu sidebar of the menu designer", () => {
        // Frozen, as the designer state holds it: the form must work on a copy.
        const menuSchema = Object.freeze(schemaOf(["_hid", "type", "bundle", "name", "label", "parent", "weight", "hiddenInLeftSidebar", "action"]));
        const menu = { _hid: MENU_HID, type: "menu", bundle: SYSTEM_BUNDLE, name: "parcels", label: "Parcels" };
        STATE.current = { menus: [menu], selectedMenuId: menu._hid, menuSchema, menuErrors: {}, newMenuIds: [] };

        render(<MenuDesignerSidebarMenuEdit />);

        expect(Object.keys(lastForm("menuEdit").schema)).toEqual(["bundle", "name", "label", "action"]);
        expect(Object.keys(menuSchema)).toContain("feature");
    });

    it("persona sidebar of the menu designer", () => {
        const personaSchema = Object.freeze(schemaOf(["_hid", "type", "bundle", "name", "label", "primaryMenu", "weight", "icon"]));
        const menuSchema = Object.freeze(schemaOf(["_hid", "type", "bundle", "name", "label", "action"]));
        const persona = { _hid: PERSONA_HID, type: "persona", bundle: SYSTEM_BUNDLE, name: "sales", label: "Sales" };
        STATE.current = { personas: [persona], menus: [], selectedPersonaId: persona._hid, personaSchema, menuSchema };

        render(<MenuDesignerSidebarPersonaEdit />);

        expect(Object.keys(lastForm("personaEdit").schema)).toEqual(["bundle", "name", "label", "icon"]);
        expect(Object.keys(personaSchema)).toContain("feature");
    });

    it("dashboard create form", () => {
        const schema = schemaOf(["_hid", "type", "bundle", "name", "label", "description", "layouts"]);
        CONFIG["/dashboards/schema"] = { schema };

        const view = render(<DashboardCreateForm />);
        view.rerender(<DashboardCreateForm />);

        const forms = formsNamed("dashboardConfigurationCreate");
        expect(forms.length).toBe(2);
        expect(Object.keys(forms[1].schema)).toEqual(["bundle", "name", "label", "description"]);
        // One schema object over a re-render. With a new one the Form would seed its start values again.
        expect(forms[1].schema).toBe(forms[0].schema);
        // The loaded schema stays whole.
        expect(Object.keys(schema)).toEqual(["_hid", "type", "bundle", "feature", "name", "label", "description", "layouts"]);
    });

    it("timeline create form, opened from the menu", () => {
        const schema = schemaOf(["_hid", "type", "bundle", "name", "label", "description", "target", "sources", "actions", "pageSize"]);
        CONFIG["/timelines/schema"] = { schema };

        const view = render(<TimelineCreateForm />);
        view.rerender(<TimelineCreateForm />);

        const forms = formsNamed("timelineConfigurationCreate");
        expect(forms.length).toBe(2);
        expect(Object.keys(forms[1].schema)).toEqual(["bundle", "name", "label", "description", "target", "pageSize"]);
        expect(forms[1].schema).toBe(forms[0].schema);
        expect(Object.keys(schema)).toEqual(["_hid", "type", "bundle", "feature", "name", "label", "description", "target", "sources", "actions", "pageSize"]);
    });

    it("timeline create form, opened on an entity", () => {
        const schema = schemaOf(["_hid", "type", "bundle", "name", "label", "description", "target", "sources", "actions", "pageSize"]);
        CONFIG["/timelines/schema"] = { schema };
        ADMIN.current = { entity: { _hid: ENTITY_HID, bundle: SYSTEM_BUNDLE } };

        render(<TimelineCreateForm />);

        expect(Object.keys(lastForm("timelineConfigurationCreate").schema)).toEqual(["name", "label", "description", "pageSize"]);
        expect(Object.keys(schema)).toContain("feature");
    });

    it("asset type form, with its group More", () => {
        const schema = schemaOf(["_hid", "type", "bundle", "name", "label", "description", "allowed", "viewer", "fields", "colour"]);
        CONFIG["/asset-types/schema"] = { schema };

        const view = render(<AssetTypeForm />);
        view.rerender(<AssetTypeForm />);

        const forms = formsNamed("assetTypeForm");
        expect(forms.length).toBe(2);
        expect(Object.keys(forms[1].schema)).toEqual(["bundle", "name", "label", "description", "allowed", "viewer", "colour"]);
        expect(forms[1].schema).toBe(forms[0].schema);
        expect(Object.keys(schema)).toEqual(["_hid", "type", "bundle", "feature", "name", "label", "description", "allowed", "viewer", "fields", "colour"]);

        // No slot of the layout places the feature field. The group More takes the field no group names.
        expect(fieldsPlacedIn(forms[1].layouts)).not.toContain(FEATURE_FIELD_HID);
        expect(fieldsPlacedIn(forms[1].layouts, "more")).toEqual([String(schema.colour._hid)]);
    });
});
