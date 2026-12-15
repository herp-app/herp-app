import type { IMenu } from "../system/menu/Menu.js";
import LabelService from "../system/labels/LabelService.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IDisplay } from "../system/displays/Display.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import Menu from "../system/menu/Menu.js";
import MenuSchema from "../system/menu/MenuSchema.js";
import MenuService from "../system/menu/MenuService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";
import type { IPermissionSubject } from "../system/permissions/PermissionChecker.js";
import EntityService from "../system/entities/EntityService.js";
import BundleService from "../system/bundles/BundleService.js";
import Role from "../system/user/Role.js";
import User from "../system/user/User.js";
import { getHid } from "../system/utils/helper.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FilterService from "../system/filters/FilterService.js";
import Resolver from "../system/resolver/Resolver.js";
import { ADMIN_DASHBOARD_HID, SYSTEM_DASHBOARD_HID, contentTypeOf, isHidOfType, typeOfHidOrType } from "herp-types";
import { mapWithConcurrency } from "../system/utils/concurrency.js";
import { mayOpenAdminArea } from "./PersonaResolver.js";
import type { IView } from "../system/views/View.js";
import { userHasEntityContentAccess } from "../system/permissions/entityConfigAccess.js";

/**
 * @file The menu resolver. It lists, reads, creates, updates and deletes menus for a user and serves
 * their schema. It hides the menus the user may not use, such as a form menu without the right on its
 * entity, or a view menu without read on the view's records (a group of entries keeps showing,
 * only without its link). What a user reads, its `_label` included, goes through the user's read mask. The menu's
 * workflow arm keeps its target as a bare hid (MENU_POPULATE_EXCLUSIONS, shared with every resolver
 * that populates menus), so a role with Workflow execute but no read keeps its trigger button.
 * The admin root menu follows the admin area switch (see mayOpenAdminArea in PersonaResolver),
 * and the System manager menu follows the `System` read permission.
 */

/**
 * Gates the menu of the System Manager dashboard (the one the core-state card
 * checks), because a user without it would only get a page of denied requests.
 * The Admin Overview menu is the admin area's root and follows the admin area
 * switch instead (see _mayUseSystemDashboardLink). The switch only opens the
 * area. The tiles on the Admin Overview still need their own rights (for example System
 * read for the core card and the latest logs, App read for the services and
 * app updates), so a flag holder without them sees those tiles fail.
 */
const permissionSystemRead = PermissionService.getInstance().createPermission({
    label: "Read the core version and update state",
    type: "allow",
    schema: "System",
    actions: ["read"],
});

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Menu",
    type: "allow",
    schema: `Menu`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Menu",
    type: "allow",
    schema: `Menu`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Menu",
    type: "allow",
    schema: `Menu`,
    actions: ["create"],
});


/**
 * Service singleton to work with menus
 *
 * @class MenuService
 */
class MenuResolver {
    private static instance: MenuResolver;
    
    /**
     * Creates an instance of MenuService.
     * @memberof MenuService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): MenuResolver {
        if (!MenuResolver.instance) {
            MenuResolver.instance = new MenuResolver();
        }

        return MenuResolver.instance;
    }


    private async _populateAction (props: {data: Menu}): Promise<IMenu> {
        const {data} = props;

        // The workflow of a trigger arm stays a bare hid (see MENU_POPULATE_EXCLUSIONS, which every
        // resolver populating menus passes, so a menu placed in a view keeps it too).
        let output: IMenu = await populateByLevel({maxLevel: 1, data, exclude: [["bundle"], ["parent"]], excludeByType: MENU_POPULATE_EXCLUSIONS}) as IMenu;

        // Populate action references manually. FieldBlock stores them as
        // primitive hid strings in _values; the Resolver dispatches per-hid.
        if (data.action?.link) {
            try {
                const linkHid = String(data.action.link);
                const type = typeOfHidOrType(linkHid);
                const populated = await Resolver.resolve(type as "BaseCollection", linkHid);
                output.action = { ...output.action as object, link: populated.cloneValues() } as IMenu["action"];
            } catch { /* reference could not be resolved */ }
        }

        return output;
    }

    /**
     * Whether the user may read the records behind the view a menu links to. It is the gate of the
     * view read itself (ViewResolver.getViewById), so a menu never offers a view whose read is
     * refused. Hovering an entry already loads its view, so the refusal came up as a permission
     * message without a click. It reads the view _populateAction put into the link: a link the
     * Resolver left a hid (not resolvable, or a type only server code may resolve) passes, as does
     * anything that is not a view. This only narrows.
     */
    private _mayReadLinkedView(action: IMenu["action"] | undefined, roles: Array<Role>, subject: IPermissionSubject): boolean {
        const link = action?.link;
        if (typeof link !== "object" || link === null || !isHidOfType(getHid(link), "View")) { return true; }
        return userHasEntityContentAccess((link as IView).entity, roles, ["read"], subject);
    }

    /**
     * Whether the left menu shows an entry below this menu. A child hidden in the sidebar is only a
     * route (like the "show" of a list), so it does not make the menu a group.
     */
    private _hasSidebarEntries(menuHid: string): boolean {
        return MenuService.getInstance().getMenus().data.some((menu) =>
            menu.parent?.toString() === menuHid && menu.values.hiddenInLeftSidebar !== true);
    }

    /**
     * What is left of a menu whose linked view the user may not read: a group without its link, so
     * the entries below it stay reachable, or nothing for a plain entry.
     */
    private _withoutUnreadableView<M extends Partial<IMenu>>(menu: M): M | undefined {
        if (!this._hasSidebarEntries(String(menu._hid))) { return undefined; }
        return { ...menu, action: _.omit(menu.action, "link") };
    }

    /**
     * Whether the user may open a menu that links to one of the core's own
     * dashboards. The Admin Overview needs the admin area switch (administrator
     * or the admin area flag), the System Manager needs the `System` read
     * permission. The switch only opens the area, the tiles on it still check
     * their own rights. Any other link is not this method's concern.
     */
    private _mayUseSystemDashboardLink(action: IMenu["action"] | undefined, roles: Array<Role>): boolean {
        if (!action?.link) { return true; }
        const linkHid = getHid(action.link);
        if (linkHid === ADMIN_DASHBOARD_HID) { return mayOpenAdminArea(roles); }
        if (linkHid === SYSTEM_DASHBOARD_HID) { return PermissionService.getInstance().permission(permissionSystemRead, roles).hasAccess(); }
        return true;
    }

    /**
     * Whether the user may use a menu that opens a create or edit form: the content permission the
     * form serves on its entity (`create` or `update`), for `subject`, so an own grant (updateOwn)
     * keeps the edit menu; which record it may edit is the record's own `_can.update`.
     */
    private async _mayUseActionForm(action: IMenu["action"] | undefined, roles: Array<Role>, subject: IPermissionSubject): Promise<boolean> {
        if (!action) { return true; }
        const isEdit = !!action.edit;
        const target: unknown = action.link ?? action.edit;
        if (!target) { return true; }

        // `link` is populated to the Form object by _populateAction; `edit` stays a hid string.
        const targetHid = getHid(target);
        if (!isHidOfType(targetHid, "Form")) { return true; }

        let form: IValues | undefined = (typeof target === "object" && target !== null && (target as IValues).entity)
            ? target as IValues
            : undefined;
        if (!form) {
            try {
                form = (await Resolver.resolve("Form" as "BaseCollection", targetHid)).cloneValues();
            } catch {
                return true;
            }
        }

        const entityHid = getHid(form?.entity) || undefined;
        if (!entityHid) { return true; }

        const entity = EntityService.getInstance().getEntityById(entityHid);
        if (!entity) { return true; }
        const bundleName = BundleService.getInstance().getBundleById(entity.bundle.toString())?.name;
        if (!bundleName) { return true; }

        const permission = PermissionService.getInstance().createPermission({
            label: `Content ${isEdit ? "update" : "create"} via menu form`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity.name),
            actions: [isEdit ? "update" : "create"],
        });
        return PermissionService.getInstance().permission(permission, roles, subject).hasAccess();
    }

    /**
     * Returns all Menus for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Menu>>}
     * @memberof MenuResolver
     */
    public async getMenus(args: {
        user: User;
        filter?: IFilter<IDisplay>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IMenu>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("menu");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const menus = MenuService.getInstance().getMenus({skip, limit, sort, filter});


        // Every menu resolves its action on its own — side by side, not one
        // after another.
        const data: IMenu[] = await mapWithConcurrency(menus.data, 5, (item) => this._populateAction({data: item}));
        
        const menusWithPermission = await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(data), menus.data, (values) => permissionReadChecker.applyPermissionOnContent(values));

        // A menu that opens a create/edit FORM is unusable without the matching
        // content permission — reading the form config is not the same as being
        // allowed to create/update the record. Drop those the user can't act on
        // (async form/entity resolution, so pre-compute the denied set).
        const droppedByFormPermission = new Set<string>();
        const usable = await mapWithConcurrency(data, 5, async (item) =>
            this._mayUseSystemDashboardLink(item.action, roles) && await this._mayUseActionForm(item.action, roles, subjectOf(user)));
        data.forEach((item, index) => {
            if (!usable[index]) { droppedByFormPermission.add(String(item._hid)); }
        });
        const actionByHid = new Map(data.map((item) => [item._hid, item.action] as const));

        // Filter out menus whose action.link was stripped by permissions —
        // the menu is unusable if the user cannot read the linked entity.
        const subject = subjectOf(user);
        const filtered = menusWithPermission.flatMap(menu => {
            const originalAction = actionByHid.get(menu._hid);
            if (originalAction?.link && !menu.action?.link) { return []; }
            if (droppedByFormPermission.has(String(menu._hid))) { return []; }
            // A view whose records the user may not read: a group stays without its link.
            if (!this._mayReadLinkedView(originalAction, roles, subject)) {
                const group = this._withoutUnreadableView(menu);
                return group ? [group] : [];
            }
            return [menu];
        });

        return {
            data: filtered,
            length: filtered.length,
        };
    }


    /**
     * Returns a specific Menu by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Menu>}
     * @memberof MenuResolver
     */
    public async getMenuById(id: string, user: User): Promise<Partial<IMenu>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const menu = MenuService.getInstance().getMenuById(id);
        if (!menu) {
            return undefined;
        }
        const populated = await this._populateAction({data: menu});
        const result = await LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(populated), menu, (values) => permissionReadChecker.applyPermissionOnContent(values));

        // Return undefined if the linked entity was stripped by permissions
        if (populated.action?.link && !result.action?.link) { return undefined; }

        // Hide a create/edit-form menu the user has no content permission for,
        // and the core's own dashboards from anyone who may not open them.
        if (!this._mayUseSystemDashboardLink(populated.action, roles)) { return undefined; }
        if (!(await this._mayUseActionForm(populated.action, roles, subjectOf(user)))) { return undefined; }
        // A view whose records the user may not read: a group stays without its link.
        if (!this._mayReadLinkedView(populated.action, roles, subjectOf(user))) { return this._withoutUnreadableView(result); }

        return result;
    }


    /**
     * Creates a Menu with user context
     *
     * @param {IMenu} menu
     * @param {User} user
     * @return {*}  {Promise<Menu>}
     * @memberof MenuResolver
     */
    public async createMenu(menu: IMenu, user: User): Promise<Partial<IMenu>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, menu);

        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("menu");
        const menuToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(menu) as IMenu,
            type: "menu",
            _hid: undefined,
        });
        const menuCreated = await MenuService.getInstance().createMenu(menuToCreate.values as IMenu);
        const output = await this._populateAction({data: menuCreated});


        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(output);
    }

    /**
     * Update a Menu with user context
     *
     * @param {IMenu} menu
     * @param {User} user
     * @return {*}  {Promise<Menu>}
     * @memberof MenuResolver
     */
    public async updateMenu(id: string, menu: Partial<IMenu>, user: User): Promise<Partial<IMenu>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, menu);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(menu);


        // One build only, in the service, against the stored menu: a second build over an already
        // complete dataset would resurrect keys the update cleared with `null` (see FormResolver).
        const menuUpdated = await MenuService.getInstance().updateMenu(id, toUpdateWithPermission as IMenu);

        // pipe result through permissions to remove forbidden fields and apply

        const output = await this._populateAction({data: menuUpdated});

        
        return  PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(output);
    }


    public async deleteMenu(id: string, user: User): Promise<void> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, {});

        const menu = MenuService.getInstance().getMenuById(id);
        if (!menu) {
            throw new Error(`Menu with id ${id} does not exist.`);
        }

        await MenuService.getInstance().deleteMenu(id);

    }


    public async getMenuSchema(user: User): Promise<{schema: ISchema}> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = new MenuSchema();
        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
        };
    }

}

export default MenuResolver;
