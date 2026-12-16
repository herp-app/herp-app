import type {IMenu } from "herp-types";
import { SYSTEM_MENU_HID } from "herp-types";

/**
 * @file The menus of the admin area that the web brings itself (the api serves the rest), and
 * `getAdminMenu`, which finds one by name. A menu's `link.name` picks its page in AdminRouting.
 */

export function getAdminMenu(name: string): IMenu {
    const found = adminMenuItems.find(menu => menu.name === name);
    if (found) {
        return found;
    }

    return adminMenuItems[0];
}

const adminMenuItems: Array<IMenu> = [
    {
        _hid: "Menu.639830ae97358f8ef3d26835",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Integration",
        name: "integration",
        parent: "Menu.611b822edddd2e37591acf25",
        action: {
            _hid: "Field__block__fields.63be89227e82c579471c29f8",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "bundles",
            },
        }
    },
    // BUNDLES
    {
        _hid: "Menu.6130bb9bf88181cba45f984a",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Bundles",
        name: "bundles",
        icon: "inventory_2",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.63be892b6c717ff689f47a35",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "bundles",
            },
        }
    },
        {
            _hid: "Menu.63be9a7f80a18b5bb69d3d64",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Add",
            name: "bundleAdd",
            parent: "Menu.6130bb9bf88181cba45f984a",
            hiddenInLeftSidebar: true,
            icon: "add",
            action: {
                _hid: "Field__block__fields.63be9a8794d7ed64966f6420",
                edit: {
                    _hid: "",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    type: "admin",
                    name: "bundleAdd",
                },
            }
        },
        {
            _hid: "Menu.63be991a1b3dcf2620eebdc9",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Edit",
            name: "bundleEdit",
            parent: "Menu.6130bb9bf88181cba45f984a",
            hiddenInLeftSidebar: true,
            icon: "edit",
            action: {
                _hid: "Field__block__fields.63be99218d9b0e3d9f62ed03",
                edit: {
                    _hid: "",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    type: "admin",
                    name: "bundleEdit",
                },
            }
        },

    // ENTITIES
    {
        _hid: "Menu.6130bbae3db212cbbdf113c7",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Entities",
        name: "entities",
        icon: "data_object",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.63be88f79caa04650b4a7b1c",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "entities",
            },
        }
    },
    {
        _hid: "Menu.63bedd9e5f2222d22f6dc8be",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Add",
        name: "entityAdd",
        parent: "Menu.6130bbae3db212cbbdf113c7",
        hiddenInLeftSidebar: true,
        icon: "add",
        action: {
            _hid: "Field__block__fields.63beddac64ca61cca3a39a7f",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "entityAdd",
            },
        }
    },
    {
        _hid: "Menu.63beddb8b5f2208a876cd90b",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Edit",
        name: "entityEdit",
        parent: "Menu.6130bbae3db212cbbdf113c7",
        hiddenInLeftSidebar: true,
        icon: "edit",
        action: {
            _hid: "Field__block__fields.63beddbf95ea7c92685dd182",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "entityEdit",
            },
        }
    },
    {
        _hid: "Menu.63beddf01fe140d9202a08f5",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Manage",
        name: "entityManage",
        parent: "Menu.6130bbae3db212cbbdf113c7",
        hiddenInLeftSidebar: true,
        icon: "arrow_forward",
        tabLabel: "Manage {{context(entity:/label;defaultValue:Entity)}}",
        action: {
            _hid: "Field__block__fields.63bede03b224814fb5ea055e",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "entityManage",
            },
        }
    },

    // Designers
    {
        _hid: "Menu.63bfe38a776ae9d175e85fd9",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Form Designer",
        name: "formDesigner",
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        action: {
            _hid: "Field__block__fields.63bfe394f47ebb3f0a9fed57",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "formDesigner",
            },
        }
    },
    {
        _hid: "Menu.6920a0b1c2d3e4f5a6b7c001",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Display Designer",
        name: "displayDesigner",
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        action: {
            _hid: "Field__block__fields.6920a0b1c2d3e4f5a6b7c002",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "displayDesigner",
            },
        }
    },
    // LAYOUTS
    {
        _hid: "Menu.68d1a2b3c4e5f6a7b8c9d001",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Layouts",
        name: "layouts",
        icon: "dashboard",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.68d1a2b3c4e5f6a7b8c9d002",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "layouts",
            },
        }
    },
    {
        _hid: "Menu.68d1a2b3c4e5f6a7b8c9d003",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Edit",
        name: "layoutDesigner",
        parent: "Menu.68d1a2b3c4e5f6a7b8c9d001",
        hiddenInLeftSidebar: true,
        icon: "edit",
        action: {
            _hid: "Field__block__fields.68d1a2b3c4e5f6a7b8c9d004",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "layoutDesigner",
            },
        }
    },
    {
        _hid: "Menu.68d1a2b3c4e5f6a7b8c9d005",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Add Template",
        name: "layoutAddTemplate",
        parent: "Menu.68d1a2b3c4e5f6a7b8c9d001",
        hiddenInLeftSidebar: true,
        icon: "add",
        action: {
            _hid: "Field__block__fields.68d1a2b3c4e5f6a7b8c9d006",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "layoutAddTemplate",
            },
        }
    },

    // DASHBOARDS
    {
        _hid: "Menu.6920d1a2b3c4e5f6a7b8c001",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Dashboards",
        name: "dashboards",
        icon: "space_dashboard",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.6920d1a2b3c4e5f6a7b8c002",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "dashboards",
            },
        }
    },
    {
        _hid: "Menu.6920d1a2b3c4e5f6a7b8c003",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Edit",
        name: "dashboardDesigner",
        parent: "Menu.6920d1a2b3c4e5f6a7b8c001",
        hiddenInLeftSidebar: true,
        icon: "edit",
        action: {
            _hid: "Field__block__fields.6920d1a2b3c4e5f6a7b8c004",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "dashboardDesigner",
            },
        }
    },
    {
        _hid: "Menu.6920d1a2b3c4e5f6a7b8c005",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Create Dashboard",
        name: "dashboardCreate",
        parent: "Menu.6920d1a2b3c4e5f6a7b8c001",
        hiddenInLeftSidebar: true,
        icon: "add",
        action: {
            _hid: "Field__block__fields.6920d1a2b3c4e5f6a7b8c006",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "dashboardCreate",
            },
        }
    },

    
    {
        _hid: "Menu.63f4e694f9e2a9da42ba5c20",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Form Create",
        name: "formCreate",
        // Parented under `entityManage` (Menu.63beddf01fe140d9202a08f5) so a
        // click on "Add" inside EntityManageFormsOverview extends the
        // breadcrumb instead of resetting it. formCreate is only invoked
        // from EntityManageFormsOverview, so reparenting is safe.
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        action: {
            _hid: "Field__block__fields.63f4e6a998a15cd274e5c440",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "formCreate",
            },
        }
    },
    {
        _hid: "Menu.6920a0b1c2d3e4f5a6b7c003",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Display Create",
        name: "displayCreate",
        // Reparented to entityManage — see the formCreate comment above.
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        action: {
            _hid: "Field__block__fields.6920a0b1c2d3e4f5a6b7c004",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "displayCreate",
            },
        }
    },

    // TIMELINES
    {
        _hid: "Menu.6a27e00100000000000000c1",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Timeline Designer",
        name: "timelineDesigner",
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        action: {
            _hid: "Field__block__fields.6a27e00100000000000000c2",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "timelineDesigner",
            },
        }
    },
    {
        _hid: "Menu.6a27e00100000000000000c3",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Timeline Create",
        name: "timelineCreate",
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        action: {
            _hid: "Field__block__fields.6a27e00100000000000000c4",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "timelineCreate",
            },
        }
    },

    // VIEWS
    {
        _hid: "Menu.6925a1b2c3d4e5f6a7b8c001",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Views",
        name: "views",
        icon: "table_view",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.6925a1b2c3d4e5f6a7b8c002",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "views",
            },
        }
    },
    {
        _hid: "Menu.6925a1b2c3d4e5f6a7b8c003",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Edit",
        name: "viewDesigner",
        parent: "Menu.6925a1b2c3d4e5f6a7b8c001",
        hiddenInLeftSidebar: true,
        icon: "edit",
        action: {
            _hid: "Field__block__fields.6925a1b2c3d4e5f6a7b8c004",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "viewDesigner",
            },
        }
    },
    {
        _hid: "Menu.6925a1b2c3d4e5f6a7b8c005",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Create View",
        name: "viewCreate",
        parent: "Menu.6925a1b2c3d4e5f6a7b8c001",
        hiddenInLeftSidebar: true,
        icon: "add",
        action: {
            _hid: "Field__block__fields.6925a1b2c3d4e5f6a7b8c006",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "viewCreate",
            },
        }
    },
    // Same admin route as `viewDesigner`, but parented under the
    // `entityManage` menu (`Menu.63beddf01fe140d9202a08f5`) so a click
    // from `EntityManageViewsOverview` extends the entityManage
    // breadcrumb instead of replacing it. Mirrors how `formDesigner`
    // sits under entityManage. EntityManageViewsOverview uses this
    // entry; the standalone `/views/` list keeps using the original
    // `viewDesigner` menu above so its breadcrumb stays consistent.
    {
        _hid: "Menu.6925a1b2c3d4e5f6a7b8c007",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Edit View",
        name: "viewDesignerInEntity",
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        icon: "edit",
        action: {
            _hid: "Field__block__fields.6925a1b2c3d4e5f6a7b8c008",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "viewDesigner",
            },
        }
    },
    // Same admin route as `viewCreate`, but parented under entityManage
    // so a click on "Add" inside EntityManageViewsOverview extends the
    // breadcrumb. viewCreate stays parented under `views` for the
    // standalone Views list (`ViewsListView`), which has its own
    // breadcrumb chain to maintain.
    {
        _hid: "Menu.6925a1b2c3d4e5f6a7b8c009",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Create View",
        name: "viewCreateInEntity",
        parent: "Menu.63beddf01fe140d9202a08f5",
        hiddenInLeftSidebar: true,
        icon: "add",
        action: {
            _hid: "Field__block__fields.6925a1b2c3d4e5f6a7b8c00a",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "viewCreate",
            },
        }
    },


    // MENU DESIGNER
    {
        _hid: "Menu.68cb0a1f3e7d4b2a1c5f9e01",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Menu Designer",
        name: "menuDesigner",
        icon: "menu",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.68cb0a2f3e7d4b2a1c5f9e02",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "menuDesigner",
            },
        }
    },

    // ASSETS
    {
        _hid: "Menu.6b0000000000000000000140",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Assets",
        name: "assets",
        icon: "perm_media",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.6b0000000000000000000141",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "assets",
            },
        }
    },

    // ASSET TYPES
    {
        _hid: "Menu.6b0000000000000000000150",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Asset Types",
        name: "assetTypes",
        icon: "category",
        parent: "Menu.6b0000000000000000000140",
        action: {
            _hid: "Field__block__fields.6b0000000000000000000151",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "assetTypes",
            },
        }
    },
        {
            _hid: "Menu.6b0000000000000000000152",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Add",
            name: "assetTypeAdd",
            parent: "Menu.6b0000000000000000000150",
            hiddenInLeftSidebar: true,
            icon: "add",
            action: {
                _hid: "Field__block__fields.6b0000000000000000000153",
                edit: {
                    _hid: "",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    type: "admin",
                    name: "assetTypeAdd",
                },
            }
        },
        {
            _hid: "Menu.6b0000000000000000000154",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Edit",
            name: "assetTypeEdit",
            parent: "Menu.6b0000000000000000000150",
            hiddenInLeftSidebar: true,
            icon: "edit",
            action: {
                _hid: "Field__block__fields.6b0000000000000000000155",
                edit: {
                    _hid: "",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    type: "admin",
                    name: "assetTypeEdit",
                },
            }
        },

    // VOCABULARIES
    {
        _hid: "Menu.6a87db542ea76192de792e4f",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Vocabularies",
        name: "vocabularies",
        icon: "list_alt",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.6a87db559fc0d43be4a1a702",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "vocabularies",
            },
        }
    },

    // APPS
    {
        _hid: "Menu.61361807e9326b85feae18e2",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Apps",
        name: "apps",
        icon: "dns",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.63be89331a7c73eb3c3cd7e5",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "apps",
            },
        }
    },
    {
        _hid: "Menu.689b4d4c5e6279930b17661e",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Manage",
        name: "appManage",
        parent: "Menu.61361807e9326b85feae18e2",
        hiddenInLeftSidebar: true,
        icon: "arrow_forward",
        action: {
            _hid: "Field__block__fields.689b4d69495e64ae21c5fa2e",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "appManage",
            },
        }
    },
    {
        _hid: "Menu.6b102b137739ead32c59a01c",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Marketplace",
        name: "appMarketplace",
        icon: "storefront",
        parent: "Menu.61361807e9326b85feae18e2",
        action: {
            _hid: "Field__block__fields.6b102c1be82603dc845225a7",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "appMarketplace",
            },
        }
    },

    // SYSTEM LOG MESSAGES — the log viewer is an admin route the menu system cannot express, so
    // this stays a web-side item; its parent is the api-served "System" menu (a system
    // configuration linking the System dashboard), under which it renders as "Logs".
    {
        _hid: "Menu.67d0a1b2c3e4f5a6b7c8d901",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Logs",
        name: "systemLogMessages",
        icon: "terminal",
        parent: SYSTEM_MENU_HID,
        action: {
            _hid: "Field__block__fields.67d0a1b2c3e4f5a6b7c8d902",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "systemLogMessages",
            },
        }
    },

    // WORKFLOWS
    {
        _hid: "Menu.61361db26c193604aec008c6",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Workflows",
        name: "workflows",
        icon: "alt_route",
        parent: "Menu.639830ae97358f8ef3d26835",
        action: {
            _hid: "Field__block__fields.63be8941c9a145e62991e10b",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "workflows",
            },
        }
    },
    {
        _hid: "Menu.6b22476505edf360fb4c4aa0",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Runs",
        name: "workflowRuns",
        icon: "history",
        parent: "Menu.61361db26c193604aec008c6",
        action: {
            _hid: "Field__block__fields.6b22476586ad3c09c44730e7",
            link: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "workflowRuns",
            },
        }
    },
    {
        _hid: "Menu.651d5500bca75722a2ac07ed",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Edit",
        name: "workflowEdit",
        parent: "Menu.61361db26c193604aec008c6",
        hiddenInLeftSidebar: true,
        icon: "edit",
        action: {
            _hid: "Field__block__fields.651d551cdceaff93c59a976c",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "workflowEdit",
            },
        }
    },
    {
        _hid: "Menu.65269859a0380c1f1ade6315",
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        label: "Add",
        name: "workflowAdd",
        parent: "Menu.61361db26c193604aec008c6",
        hiddenInLeftSidebar: true,
        icon: "plus",
        action: {
            _hid: "Field__block__fields.652698629a9c165b92835913",
            edit: {
                _hid: "",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "admin",
                name: "workflowAdd",
            },
        }
    },
];

export default adminMenuItems;