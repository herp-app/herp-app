import type { IMenu } from "./Menu.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import MenuSchema from "./MenuSchema.js";
import Menu from "./Menu.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";


/**
 * Service singleton to work with menus
 *
 * @class MenuService
 */
class MenuService {
    private static instance: MenuService;

    private menus: Array<Menu> = [];

    public static getInstance(): MenuService {
        if (!MenuService.instance) {
            MenuService.instance = new MenuService();
        }

        return MenuService.instance;
    }

    /**
     * Rebuild the menus from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.menus], () => this.init());
    }

    public async init() {
        // Load system menus
        const systemMenus = SystemConfigurationService.getInstance().getConfigurationsByType("menu");
        for (const configuration of systemMenus) {
            const schema = new MenuSchema();
            schema.protectFields(configuration.protectedFields);
            try {
                let newMenu = schema.build(configuration.configuration as IMenu);
                this.menus.push(newMenu);
            } catch (e) {
                console.log("Error in menu", configuration.configuration, e);
            }
        }

        // Load menus from configurations
        const configurationService = ConfigurationService.getInstance();
        const configMenus = await configurationService.getConfigurationsByType("menu");
        for (const configuration of configMenus) {
            await setConfiguration<IMenu, MenuSchema, Menu>(
                configuration as IMenu,
                new MenuSchema(),
                this.menus,
                menu => menu.name === (configuration as IMenu).name && menu.bundle.toString() === (configuration as IMenu).bundle.toString(),
            );
        }
    }


    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }


    /**
     * Creates a new menu
     *
     * @param {IMenu} menuConfiguration
     * @return {*}  {Promise<Menu>}
     * @memberof MenuService
     */
    public async createMenu(menuConfiguration: IMenu): Promise<Menu> {
        const schema = new MenuSchema();
        const newMenu = schema.build(menuConfiguration);

        const existingMenuArrayIndex = this.menus.findIndex(menu => menu.name === menuConfiguration.name && menu.bundle.toString() === menuConfiguration.bundle.toString()); // name property has to be unique

        if (existingMenuArrayIndex < 0) {
            this.menus.push(newMenu);
            const values = newMenu.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Create menu ${values.name}`,
                [{ action: 'ensureMenu', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    tabLabel: values.tabLabel,
                    icon: values.icon,
                    parent: values.parent?.toString(),
                    weight: values.weight,
                    action: values.action,
                    hiddenInLeftSidebar: values.hiddenInLeftSidebar,
                    tooltip: values.tooltip,
                }}],
            );
            return newMenu;
        } else {
            throw new Error(`The Menu ${newMenu.name} can not be created. The menu already exists.`);
        }
    }


    /**
     * Updates an existing menu
     *
     * @param {IMenu} menuConfiguration
     * @return {*}  {Promise<Menu>}
     * @memberof MenuService
     */
    public async updateMenu(id: string, menuConfiguration: IMenu): Promise<Menu> {

        const existingMenuArrayIndex = this.menus.findIndex(menu => menu._hid.toString() === id); // name property has to be unique

        if (existingMenuArrayIndex >= 0) {
            this.menus[existingMenuArrayIndex] = this.menus[existingMenuArrayIndex].schema.build(menuConfiguration, this.menus[existingMenuArrayIndex].values);
            const values = this.menus[existingMenuArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Update menu ${values.name}`,
                [{ action: 'ensureMenu', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    tabLabel: values.tabLabel,
                    icon: values.icon,
                    parent: values.parent?.toString(),
                    weight: values.weight,
                    action: values.action,
                    hiddenInLeftSidebar: values.hiddenInLeftSidebar,
                    tooltip: values.tooltip,
                }}],
            );
            return this.menus[existingMenuArrayIndex];
        } else {
            throw new Error(`The Menu ${menuConfiguration.name} with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns a menus with a specific id
     *
     * @return {*}  {Array<Menu>}
     * @memberof MenuService
     */
    getMenuById(id: string): Menu {
        return this.menus.find(menu => menu._hid.toString() === id);
    }


    /**
     * Deletes a menu by id
     *
     * @param {string} id
     * @return {*}  {Promise<void>}
     * @memberof MenuService
     */
    public async deleteMenu(id: string): Promise<void> {
        const existingMenuArrayIndex = this.menus.findIndex(menu => menu._hid.toString() === id);

        if (existingMenuArrayIndex >= 0) {
            const menu = this.menus[existingMenuArrayIndex];
            const values = menu.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Delete menu ${values.name}`,
                [{ action: 'removeMenu', params: { name: values.name, bundle: bundleName, bundleHid: values.bundle.toString() } }],
            );
            this.menus.splice(existingMenuArrayIndex, 1);
        } else {
            throw new Error(`The Menu with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns all available menus
     *
     * @return {*}  {Array<Menu>}
     * @memberof MenuService
     */
    getMenus(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; }): IListResponse<Menu> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            const query = new Query(filter.fields);
            // _values now holds primitive hid strings — mingo's `$eq`
            // matches directly, no JSON roundtrip needed.
            const docs = this.menus.map(m => m.values);
            const count = query.find(docs).count();

            const byHid = new Map<string, Menu>();
            for (const m of this.menus) byHid.set(m._hid.toString(), m);

            const sorted = query.find<IMenu>(docs)
                .sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit)
                .all();

            const data: Menu[] = [];
            for (const raw of sorted) {
                if (!raw?._hid) continue;
                const m = byHid.get(String(raw._hid));
                if (m) data.push(m);
            }

            return { data, length: count };
        }

        return {
            data: this.menus,
            length: this.menus.length,
        };
    }
}

// Singleton export
export default MenuService;