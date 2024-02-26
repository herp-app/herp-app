import { ISchema } from "../fields/ISchema";
import { IViewType } from "./IView";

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