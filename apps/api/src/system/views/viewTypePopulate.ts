import { viewTypeKeyOf, type ViewTypeKey } from "herp-types";
import Resolver from "../resolver/Resolver.js";
import { consoleLog } from "../utils/helper.js";

/**
 * @file The extra populate step of a view type. The view resolver populates a view only some levels
 * deep. A view type that needs more adds a function here.
 */

type PopulateStep = (config: unknown) => Promise<void>;

/**
 * Populates the display widgets of the table columns.
 * The populate of the view resolves a widget that exists. A widget that is still a hid after it
 * could not be resolved there. It gets one more try here and is removed when it does not exist.
 */
async function populateTableColumnWidgets(config: unknown): Promise<void> {
    const columns = (config as { columns?: Array<{ widget?: unknown }> } | undefined)?.columns;
    if (!columns) {
        return;
    }

    for (const column of columns) {
        if (column.widget && typeof column.widget === "string") {
            try {
                const widget = await Resolver.resolve("FieldWidget", column.widget);
                column.widget = widget.cloneValues();
            } catch (e) {
                // The widget does not exist. Remove it, then the column uses the default widget of the field.
                consoleLog("populateTableColumnWidgets: column widget could not be resolved", column.widget, e);
                delete column.widget;
            }
        }
    }
}

const VIEW_TYPE_POPULATE: Partial<Record<ViewTypeKey, PopulateStep>> = {
    table: populateTableColumnWidgets,
};

/** Runs the extra populate step of the view type that is set. It changes the given object. */
export async function populateViewType(viewType: unknown): Promise<void> {
    const key = viewTypeKeyOf({ viewType: viewType as Partial<Record<ViewTypeKey, unknown>> | undefined });
    if (!key) {
        return;
    }
    await VIEW_TYPE_POPULATE[key]?.((viewType as Record<ViewTypeKey, unknown>)[key]);
}
