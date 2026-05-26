import type { IMenu } from "../system/menu/Menu.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IDisplay } from "../system/displays/Display.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import Menu from "../system/menu/Menu.js";
import MenuSchema from "../system/menu/MenuSchema.js";
import MenuService from "../system/menu/MenuService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FilterService from "../system/filters/FilterService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import Resolver from "../system/resolver/Resolver.js";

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

        let output: IMenu = await populateByLevel({maxLevel: 1, data, exclude: [["bundle"], ["parent"]]}) as IMenu;

        // Populate action references manually. FieldBlock stores them as
        // primitive hid strings in _values; the Resolver dispatches per-hid.
        if (data.action?.link) {
            try {
                const linkHid = String(data.action.link);
                const type = linkHid.split(".")[0];
                const populated = await Resolver.resolve(type as "BaseCollection", linkHid);
                output.action = { ...output.action as object, link: populated.getValuesSave() } as IMenu["action"];
            } catch { /* reference could not be resolved */ }
        }

        return output;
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


        const data: IMenu[] = [];
        for (const item of menus.data) {
            const populated = await this._populateAction({data: item});
            data.push(populated);
        }
        
        const menusWithPermission = permissionReadChecker.applyPermissionOnContents(data);

        // Filter out menus whose action.link was stripped by permissions —
        // the menu is unusable if the user cannot read the linked entity.
        const filtered = menusWithPermission.filter(menu => {
            const originalAction = data.find(d => d._hid === menu._hid)?.action;
            if (originalAction?.link && !menu.action?.link) return false;
            return true;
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
        const result = permissionReadChecker.applyPermissionOnContent(populated);

        // Return undefined if the linked entity was stripped by permissions
        if (populated.action?.link && !result.action?.link) return undefined;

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

        // Trigger events
        EventLogService.getInstance().emit({
            source: ["menu", (await Resolver.resolve("Bundle", menuCreated.bundle)).name, menuCreated.name], 
            action: "create", 
            name: "menu:create", 
            payload: {data: menuCreated._hid.toString()},
        });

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


        const loadedMenu = await MenuService.getInstance().getMenuById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("menu");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const menuUpdateData = schemaUpdate.build(toUpdateWithPermission as IMenu, loadedMenu.values);

        const menuUpdated = await MenuService.getInstance().updateMenu(id, menuUpdateData.values);

        // pipe result through permissions to remove forbidden fields and apply

        const output = await this._populateAction({data: menuUpdated});

        EventLogService.getInstance().emit({
            source: ["menu", (await Resolver.resolve("Bundle", menuUpdated.bundle)).name, menuUpdated.name], 
            action: "update", 
            name: "menu:update", 
            payload: {data: menuUpdated._hid.toString()},
        });
        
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

        EventLogService.getInstance().emit({
            source: ["menu", menu.name],
            action: "delete",
            name: "menu:delete",
            payload: {data: id},
        });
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
