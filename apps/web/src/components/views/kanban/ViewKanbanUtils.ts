import type { IView } from "herp-types";


export function getKanbanOrderFieldName(configuration: IView): string | undefined {
    if (configuration.viewType?.kanban && configuration.viewType.kanban.weight) {
        let val = configuration.viewType.kanban.weight.name;
        for (const [key, field] of Object.entries(configuration.entity.fields)) {
            if (field.name === configuration.viewType.kanban.weight.name) {
                val = key;
            }
        }
        return val;
    }
}

export function getKanbanColumnFieldName(configuration: IView): string | undefined {
    if (configuration.viewType?.kanban && configuration.viewType.kanban.columns) {
        let val = configuration.viewType.kanban.columns.name;
        for (const [key, field] of Object.entries(configuration.entity.fields)) {
            if (field.name === configuration.viewType.kanban.columns.name) {
                val = key;
            }
        }
        return val;
    }
}

