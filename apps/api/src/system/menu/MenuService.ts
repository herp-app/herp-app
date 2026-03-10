import type { IMenu } from "./Menu.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import MenuSchema from "./MenuSchema.js";
import Menu from "./Menu.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import _ from 'lodash';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import { consoleLog } from "../utils/helper.js";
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
            this._setMenu(configuration as IMenu);
        }
    }


    /**
     * Creates or updates an menu with given data depending if the menu exists already or not.
     *
     * @param {IMenu} menuConfiguration
     * @return {*}  {Menu}
     * @memberof MenuService
     */
    private _setMenu(configuration: IMenu): Menu {
        let saveBack: boolean = false; // at the and if saveBack is true the configuration will be updating on the filesystem
        let menuConfiguration = configuration;
        const schema = new MenuSchema();


        // validate data with the menu schema
        try {
            const newMenu = schema.build(menuConfiguration);

            // if the schema manipulates the data e.g. missing _hid then we have to save it back to configuration files.
            if (!_.isEqual(configuration, newMenu.values)) {
                menuConfiguration = newMenu.values;
                saveBack = true;
            }


            const existingMenuArrayIndex = this.menus.findIndex(menu => menu.name === menuConfiguration.name && menu.bundle.toString() === menuConfiguration.bundle.toString());

            if (existingMenuArrayIndex >= 0) {
                this.menus[existingMenuArrayIndex] = this.menus[existingMenuArrayIndex].schema.build(menuConfiguration, this.menus[existingMenuArrayIndex].values);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(this.menus[existingMenuArrayIndex].values);
                }
                return this.menus[existingMenuArrayIndex];
            } else {
                this.menus.push(newMenu);
                if (saveBack) {
                    ConfigurationDAO.getInstance().set(newMenu.values);
                }
                return newMenu;
            }
        } catch (e) {
            consoleLog(`The configuration ${menuConfiguration.name} is not valid`, e);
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
            const menuToDelete = {...this.menus[existingMenuArrayIndex].values, deleted: true} as IMenu;
            this.menus[existingMenuArrayIndex] = this.menus[existingMenuArrayIndex].schema.build(menuToDelete, this.menus[existingMenuArrayIndex].values);
            const values = this.menus[existingMenuArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Delete menu ${values.name}`,
                [{ action: 'removeMenu', params: { name: values.name, bundle: bundleName } }],
            );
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
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
                        let query = new Query(filter.fields);
            const menusRaw = this.menus.map(m => m.getValuesSave()); // To get filter work we need extracted raw values
            let cursor = query.find<IMenu>(menusRaw);
            const count = query.find(menusRaw).count();

            const list = cursor.all();

            return {
                data: _.intersectionWith(this.menus, list, (a, b) => a._hid.toString() === b._hid.toString()),  // filter from result to return real instance
                length: count,
            };
        }

        return {
            data: this.menus,
            length: this.menus.length,
        };
    }
}

// Singleton export
export default MenuService;