import type { IDisplay, ISchema, IViewType, LayoutField } from "herp-types";

/**
 * @file Builders of view configurations made in code (admin lists): a table view or a card list
 * view from an entity schema, with the columns or card fields to show.
 */

export function getTableViewConfigFromSchema(name: string, schema: ISchema, options: { bundle?: string; label?: string; columnsByName?: Array<string>}): IViewType<"table"> {
    const bundle = options.bundle ? options.bundle : "system";
    const label = options.label ? options.label : name;

    let newConfig: IViewType<"table"> = {
        _hid: "admin." + name,
        bundle,
        entity: {
            bundle,
            name,
            fields: {},
            label,
            type: "entity",
            _hid: "Entity.6130d1c90fe8d5d65f214d3a"
        },
        label,
        type: "view",
        name,
        viewType: {
            table: {
                columns: [],
            },
        }
    }

    for (const [fieldName, field] of Object.entries(schema)) {
        newConfig.entity.fields[fieldName] = field;
        newConfig.viewType.table.columns.push({
            field: field,
            sortable: true,
        })
    }

    if (options.columnsByName) {
        newConfig.viewType.table.columns = [];

        for (const column of options.columnsByName) {
            const field = Object.entries(schema).find(([fieldName]) => fieldName === column);

            if (field) {
                newConfig.viewType.table.columns.push({
                    field: field[1],
                    sortable: true,
                })
            }
        }
    }

    return newConfig;
}

/**
 * Build an in-code card-list view config from an entity schema — the
 * card-list analogue of {@link getTableViewConfigFromSchema}. Instead of
 * per-column definitions, cardList renders each item through a single
 * Display; here the Display carries no explicit layout, so it renders the
 * entity's fields in order. `columnsByName` therefore filters the entity's
 * `fields` map (in order) to control which fields each card shows, mirroring
 * the table's chosen columns.
 */
export function getCardListViewConfigFromSchema(name: string, schema: ISchema, options: { bundle?: string; label?: string; columnsByName?: Array<string>; columnsCount?: number; displayLayouts?: LayoutField }): IViewType<"cardList"> {
    const bundle = options.bundle ? options.bundle : "system";
    const label = options.label ? options.label : name;
    const columnsCount = options.columnsCount ?? 4;

    // The card renders the entity's `fields` in order (no explicit layout),
    // so filter the map to `columnsByName` when provided to show just those.
    const fields: ISchema = {};
    if (options.columnsByName) {
        for (const fieldName of options.columnsByName) {
            if (schema[fieldName]) fields[fieldName] = schema[fieldName];
        }
    } else {
        for (const [fieldName, field] of Object.entries(schema)) fields[fieldName] = field;
    }

    const entity = {
        bundle,
        name,
        fields,
        label,
        type: "entity" as const,
        _hid: "Entity.6130d1c90fe8d5d65f214d3a",
    };

    const display = {
        _hid: "admin." + name + "CardDisplay",
        type: "display",
        bundle,
        name: name + "Card",
        label,
        entity,
        // When provided, the cards render through this layout (title / meta
        // grid / …) instead of the default fields-in-order stack.
        ...(options.displayLayouts ? { layouts: options.displayLayouts } : {}),
    } as unknown as IDisplay;

    const newConfig: IViewType<"cardList"> = {
        _hid: "admin." + name,
        bundle,
        entity,
        label,
        type: "view",
        name,
        viewType: {
            cardList: {
                display,
                columnsCount,
            },
        },
    };

    return newConfig;
}