import SystemConfigurationService from "./SystemConfigurationService.js";

/**
 * @file The system configurations of tenants: the entity, its fields, the form and the views. Each
 * placement of the form carries its stable id.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

export default function tenantSystemConfiguration() {
    const sysConf = SystemConfigurationService.getInstance();

    // ── Field definitions ────────────────────────────────────────────────

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.69f0e00100000000000000a1",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenantName",
            fieldType: "string",
            label: "Name",
            description: "Machine readable identifier of the tenant.",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.69f0e00100000000000000a2",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenantTitle",
            fieldType: "string",
            label: "Title",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.69f0e00100000000000000a3",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenantTimezone",
            fieldType: "enumeration",
            label: "Timezone",
            description: "IANA timezone identifier (e.g. Europe/Berlin).",
            optional: true,
            options: { itemsSource: "timezones" },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.69f0e00100000000000000a4",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenantLanguage",
            fieldType: "enumeration",
            label: "Language",
            description: "ISO 639-1 language code (e.g. en, de).",
            optional: true,
            options: { itemsSource: "languages" },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__enumeration.69f0e00100000000000000a5",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenantBaseCurrency",
            fieldType: "enumeration",
            label: "Base Currency",
            description: "ISO 4217 currency code (e.g. EUR, USD).",
            optional: true,
            options: { itemsSource: "currencies" },
        },
        protectedFields: [],
    });

    // logo — the tenant's brand image, shown in the tenant switcher app bar.
    // Reference into the Asset module, typed by the system Image AssetType.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__asset.69f0e00100000000000000a8",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenantLogo",
            fieldType: "asset",
            label: "Logo",
            description: "Brand image of the tenant, shown in the tenant switcher.",
            optional: true,
            assetType: "AssetType.6b0000000000000000000120",
        },
        protectedFields: [],
    });

    // The reference field that gets injected into every content schema
    // so each piece of content can be linked to a tenant.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__reference.69f0e00100000000000000a6",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "tenant",
            fieldType: "reference",
            label: "Tenant",
            description: "The tenant this content belongs to.",
            protected: true,
            reference: {
                type: "Content__system__tenants",
            },
        },
        protectedFields: [],
    });

    // Opts an entity OUT of the automatic `tenant` field injection. Phrased as a
    // disable flag on purpose: unset, false and "unchecked in the form" then all
    // mean the same thing — the ordinary case, a tenant-scoped entity. Used by
    // EntitySchema / ContentSchema.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__boolean.69f0e00100000000000000a7",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "disableTenantScope",
            fieldType: "boolean",
            label: "No tenant scope",
            description: "Records of this entity belong to the installation, not to a tenant.",
            optional: true,
        },
        protectedFields: [],
    });

    // ── Tenant entity ────────────────────────────────────────────────────

    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.69f0e00100000000000000b1",
            type: "entity",
            bundle: SYSTEM_BUNDLE,
            name: "tenants",
            label: "Tenant",
            description: "A tenant scopes content for multi-tenancy.",
            disableTenantScope: true,
            fields: {
                name: sysConf.getHid("field", "system", "tenantName"),
                title: sysConf.getHid("field", "system", "tenantTitle"),
                timezone: sysConf.getHid("field", "system", "tenantTimezone"),
                language: sysConf.getHid("field", "system", "tenantLanguage"),
                baseCurrency: sysConf.getHid("field", "system", "tenantBaseCurrency"),
                logo: sysConf.getHid("field", "system", "tenantLogo"),
            },
        },
        protectedFields: ["type", "bundle", "name"],
    });

    // ── Tenant table view ────────────────────────────────────────────────

    sysConf.setConfiguration({
        configuration: {
            _hid: "View.69f0e00100000000000000d1",
            type: "view",
            bundle: SYSTEM_BUNDLE,
            name: "tenantsList",
            label: "Tenants",
            description: "List of all tenants.",
            entity: "Entity.69f0e00100000000000000b1",
            actions: [
                "Menu.69f0e00100000000000000e3",
            ],
            viewType: {
                table: {
                    columns: [
                        { field: "Field__string.69f0e00100000000000000a1", sortable: true },
                        { field: "Field__string.69f0e00100000000000000a2", sortable: true },
                        { field: "Field__enumeration.69f0e00100000000000000a3", sortable: true },
                        { field: "Field__enumeration.69f0e00100000000000000a4", sortable: true },
                        { field: "Field__enumeration.69f0e00100000000000000a5", sortable: true },
                    ],
                    rowActions: [
                        "Menu.69f0e00100000000000000e2",
                        "Menu.69f0e00100000000000000e4",
                    ],
                },
            },
        },
        protectedFields: ["type", "bundle", "name", "entity"],
    });

    // ── Form ────────────────────────────────────────────────────────────

    sysConf.setConfiguration({
        configuration: {
            _hid: "Form.69f0e00100000000000000c1",
            type: "form",
            bundle: SYSTEM_BUNDLE,
            name: "tenantsForm",
            label: "Tenant",
            entity: "Entity.69f0e00100000000000000b1",
            layouts: [
                {
                    layout: "Layout.70866b7a6a08f4edbfecbd62", // three column layout
                    slots: [
                        {
                            element: {
                                text: {
                                    body: "## About tenants\n\nA **tenant** is the top-level account container in herp. Every record — entities, fields, forms, displays, content — lives under exactly one tenant. Use the fields on the right to set the tenant's identifier, display name, timezone, language, and base currency. Most of these are referenced by reports, exports, and locale-aware widgets across the system.",
                                    wrapper: "card",
                                },
                            },
                            _hid: "Item.6aff1496e986c106d80d30ea",
                            slotId: "left",
                        },
                        { _hid: "Item.6aff1496be3a89e013841fa2", element: { field: { fieldReference: "Field__string.69f0e00100000000000000a1" } }, slotId: "middle" },
                        { _hid: "Item.6aff1496e83c91f275ab4bba", element: { field: { fieldReference: "Field__string.69f0e00100000000000000a2" } }, slotId: "middle" },
                        { _hid: "Item.6aff14964c5b234e07d396b1", element: { field: { fieldReference: "Field__enumeration.69f0e00100000000000000a3" } }, slotId: "middle" },
                        { _hid: "Item.6aff149620821fbb936aa94a", element: { field: { fieldReference: "Field__enumeration.69f0e00100000000000000a4" } }, slotId: "middle" },
                        { _hid: "Item.6aff1497ca1928a05ece9645", element: { field: { fieldReference: "Field__enumeration.69f0e00100000000000000a5" } }, slotId: "middle" },
                        { _hid: "Item.6aff1497ce714ac7a88e718e", element: { field: { fieldReference: "Field__asset.69f0e00100000000000000a8" } }, slotId: "middle" },
                    ],
                },
            ],
        },
        protectedFields: ["type", "bundle", "name", "entity"],
    });

    // ── Menus ───────────────────────────────────────────────────────────

    // Top-level menu: Tenants list
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.69f0e00100000000000000e1",
            type: "menu",
            bundle: SYSTEM_BUNDLE,
            name: "tenants",
            label: "Tenants",
            icon: "business",
            parent: "Menu.6398278ede9e82464566f75f",
            action: {
                link: "View.69f0e00100000000000000d1",
            },
        },
        protectedFields: ["type", "bundle", "name", "link"],
    });

    // Edit menu (row action)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.69f0e00100000000000000e2",
            type: "menu",
            bundle: SYSTEM_BUNDLE,
            name: "tenantsEdit",
            label: "Edit",
            icon: "edit",
            parent: "Menu.69f0e00100000000000000e1",
            hiddenInLeftSidebar: true,
            action: {
                edit: "Form.69f0e00100000000000000c1",
            },
            tabLabel: "{{context(formValues:/title;defaultValue:Tenant)}}",
        },
        protectedFields: ["type", "bundle", "name", "link"],
    });

    // Add menu
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.69f0e00100000000000000e3",
            type: "menu",
            bundle: SYSTEM_BUNDLE,
            name: "tenantsAdd",
            label: "Tenants Add",
            icon: "add",
            parent: "Menu.69f0e00100000000000000e1",
            hiddenInLeftSidebar: true,
            action: {
                link: "Form.69f0e00100000000000000c1",
            },
        },
        protectedFields: ["type", "bundle", "name", "link"],
    });

    // Delete menu (soft-delete row action)
    sysConf.setConfiguration({
        configuration: {
            _hid: "Menu.69f0e00100000000000000e4",
            type: "menu",
            bundle: SYSTEM_BUNDLE,
            name: "tenantsDelete",
            label: "Delete",
            icon: "delete",
            parent: "Menu.69f0e00100000000000000e1",
            hiddenInLeftSidebar: true,
            action: {
                delete: "Entity.69f0e00100000000000000b1",
            },
        },
        protectedFields: ["type", "bundle", "name", "link"],
    });
}
