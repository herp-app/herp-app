import type { IMenu, IValues } from "herp-types";
import type { SidebarRailSection } from "herp-ui";
import type { ComponentProps, ReactElement } from "react";
import { Icon, IconButton } from "herp-ui";
import { useMemo } from "react";
import { DataContextProvider } from "../../../app/dataContext/DataContext";
import FormSection from "../../../sections/user/FormSection";
import { EmbeddedSection } from "../../../ui/section/EmbeddedSection";
import { SidebarRailFrame } from "../../layout/LayoutSidebarRail";
import useMenuPrefill from "../../menus/useMenuPrefill";
import { useT } from "../../translation/Translation";
import { ViewRecordBindingContext } from "../viewRecordBinding";
import { getHid } from "../../../utils/helper";

/**
 * @file The create form of a view in the sidebar rail of the view. A calendar opens it with a click
 * on a free slot. The rail has one section: the title of the create menu with a close button, and
 * the form the menu links, as the form page of the menu shows it (FormSection, embedded). The form
 * starts with the menu's own prefill and the values the view gives (the time of the slot). The values
 * of the view win. Other values (another slot) start the form again. The form saves with its save
 * button, not by itself. After the save the view gets the hid of the new record and shows it in the
 * normal record rail. The tab stays as it is. The close button cancels.
 * When the new record may not be read, the form starts again and the view hears it on its own.
 * The form sits in its own data context scope with the menu's action and the prefill, as a tab that
 * opened the menu has them. Its contentId is empty, so it creates, and the record of a page the view
 * sits on (a calendar on a customer page) does not reach the layout elements of the form.
 */

export interface RecordRailCreateProps {
    /** The create action of the view: a menu whose action links a form (action.link is a Form object or a Form hid). */
    menu: IMenu;
    /** Values the form starts with, e.g. the time of the clicked slot. They win over the menu's own prefill. */
    prefill: IValues;
    /** The place of the rail, like RecordRail's target. */
    target: HTMLElement | null;
    /** Called with the hid of the new record after the save went through. */
    onCreated: (hid: string) => void;
    /** Called after the save went through when the user may not read the new record (no hid). */
    onCreatedUnreadable?: () => void;
    /** Called when the person closes the create form without saving. */
    onCancel: () => void;
}

/** The form FormSection takes. */
type MenuForm = ComponentProps<typeof FormSection>["form"];

/** The id of the one section of the create rail. */
const CREATE_SECTION = "__create";
/** The key the width and the collapsed state of the create rail are remembered under. */
const CREATE_RAIL_KEY = "recordRailCreate";

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/** The form the menu's action links, or undefined when the action links no form. */
function formOfMenu(menu: IMenu | undefined): MenuForm | undefined {
    const link: unknown = menu?.action?.link;
    if (!menu || !link) return undefined;
    const hid = getHid(link);
    if (!hid) return undefined;
    // A link that is only a hid: a form hid starts with "Form.".
    if (typeof link === "string") {
        return hid.startsWith("Form.")
            ? { _hid: hid, type: "form", bundle: "", name: "", label: menu.label, entity: "" }
            : undefined;
    }
    if (typeof link !== "object") return undefined;
    const linked = link as Record<string, unknown>;
    if (linked.type !== "form" && !hid.startsWith("Form.")) return undefined;
    return {
        _hid: hid,
        type: "form",
        bundle: textOf(linked.bundle),
        name: textOf(linked.name),
        label: textOf(linked.label) || menu.label,
        description: textOf(linked.description) || undefined,
        entity: getHid(linked.entity),
    };
}

/** True when the menu can create in the rail: its action links a form (not a view, display, edit, workflow). */
export function canCreateInRail(menu: IMenu | undefined): boolean {
    return formOfMenu(menu) !== undefined;
}

export default function RecordRailCreate(props: RecordRailCreateProps): ReactElement | null {
    const { menu, prefill, target, onCreated, onCreatedUnreadable, onCancel } = props;
    const t = useT();
    const form = useMemo(() => formOfMenu(menu), [menu]);
    // The menu's prefill is resolved here, in the context of the view, as a click on the menu does.
    const menuPrefill = useMenuPrefill(menu);
    // The values of the view win over the menu's own prefill.
    const values = useMemo<IValues>(() => ({ ...menuPrefill, ...prefill, _hid: "" }), [menuPrefill, prefill]);
    const action = useMemo<IValues>(() => ({ ...menu.action, _hid: getHid(menu._hid) }), [menu]);
    // Other values or another form start the form again. The same values as a new object keep it.
    const formKey = `${getHid(form?._hid)}|${JSON.stringify(values)}`;

    const sections = useMemo<SidebarRailSection[]>(() => {
        if (!form) return [];
        return [{
            id: CREATE_SECTION,
            title: t(menu.label),
            icon: "add",
            // The form holds what the person typed: it stays while the section is closed.
            keepMounted: true,
            action: <IconButton size="small" aria-label={t("Close")} onClick={onCancel}>
                <Icon name="close" size="md" />
            </IconButton>,
            children: <ViewRecordBindingContext.Provider value={undefined}>
                <EmbeddedSection>
                    <DataContextProvider
                        key={formKey}
                        contextName="view-sidebar-create"
                        initialData={{
                            action: { values: action, schema: {} },
                            prefill: { values, schema: {} },
                            // An empty contentId hides the record of the page the view sits on, as a
                            // create tab has none. Layout elements of the form (a timeline, workflow
                            // actions, pills) find "no record" then, and FormSection creates.
                            contentId: { values: { _hid: "", contentId: "" }, schema: {} },
                        }}
                    >
                        <FormSection form={form} onCreated={onCreated} onCreatedUnreadable={onCreatedUnreadable} />
                    </DataContextProvider>
                </EmbeddedSection>
            </ViewRecordBindingContext.Provider>,
        }];
    }, [form, t, menu.label, onCancel, formKey, action, values, onCreated, onCreatedUnreadable]);

    if (!form) return null;

    // `reveal` opens the rail on the form, also when the person left the rail collapsed.
    return <SidebarRailFrame storageKey={CREATE_RAIL_KEY} target={target} sections={sections} reveal={CREATE_SECTION} />;
}
