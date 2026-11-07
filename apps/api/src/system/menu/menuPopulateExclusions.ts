import type { PopulateExclusionsByType } from "../schemas/SchemaUtils.js";

/**
 * @file What a populate leaves as stored on a menu, wherever it places one: the menu read itself,
 * a view's row and header actions, a display's or form's actions, an entity's default menu. Every
 * resolver that populates menus passes it to populateByLevel (`excludeByType`).
 */

/**
 * The workflow of a menu's trigger arm stays a bare hid. The button only needs the hid and the
 * trigger key (it asks `trigger-info` for the rest, gated by `execute`); a populated workflow is a
 * read of its configuration, which the read mask strips from every role holding `Workflow:
 * execute` without `read`, and the button went dead.
 */
export const MENU_POPULATE_EXCLUSIONS: PopulateExclusionsByType = {
    Menu: [["action", "workflow", "workflow"]],
};
