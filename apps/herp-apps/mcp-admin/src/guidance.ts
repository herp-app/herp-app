import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CONTENT_UPDATE_RULE } from "./contentTools.js";

/**
 * @file The guidance of the admin server, in two places. The instructions come with `initialize`,
 * so a client holds the rules in every session. The prompt `setup` is the longer briefing an admin
 * starts by hand; in Claude Code its command is built from the name the server was added under, so
 * with the Readme's name it is /mcp__herp-admin__setup. Both tell a model how to build herp
 * configuration without breaking what is there: what to read first, how an update works (herp
 * merges below a sent key, and null does not clear everywhere), that an entity update sends the
 * full fields map and a new field goes in under its own name, that an entity is created without
 * fields and gets them by update, the save order, and what it must
 * leave to the admin: a field removal, a type change, a rename, roles. They also say where the parts
 * of a layout and the slot elements are described, how deep loops nest, how a menu trigger
 * becomes an action of a record, that the rail of a record page holds a timeline (ask before
 * creating one), that a timeline names a compact display of its own per source to which the
 * record-page rules do not apply, the design rules of every record page (fields in fieldsets, a wrapper strip of key
 * facts on top, an Edit menu on the display and a Show menu on the form, and an embedded view of
 * its own without filter, sorting and multiple selection), and that the left menu
 * shows a top-level persona menu as a group heading and never
 * runs its action. For records they say what a record is, to read its entity first, how an update
 * merges (the text of the update tool, with its list exceptions), that the content tools work in the
 * default tenant and report an answer without a record as an error, and that there is no delete.
 * An app's docs are read with get_app_docs before building with it. A field document takes a sent
 * list whole.
 */

/** The rules both texts share, one per line. */
const RULES = [
    "Structure is built only through config documents (bundle, field, entity, layout, form, view, display, menu and the others). Domain logic and automation go into workflows, never into anything else.",
    "Before you write a document, read the schema of its type (get_config_schema; for a field list_field_types, for a field widget list_widget_types, for a workflow node get_workflow_node_type, for the parts of a layout get_layout_element_schemas) and, for an update, the current document (get_config).",
    "update_config is a partial update. A top-level key you leave out keeps its value. Below a key you send, herp merges with the stored value: in a map or a document an entry you leave out stays, and an item of a list is matched with the stored item at the same position, or with the same _hid where the items carry one. To remove an entry of a map or a document, send that entry as null. A list is as long as the list you send. In a field document a sent list replaces the stored list whole.",
    "null on a top-level key clears it only where the type takes that: never on a field, and on a workflow or an asset type only the description. After an update that removes or clears something, read the document back (get_config) and check that it is gone. The answer of update_config does not show it.",
    "Never send a _hid on create, herp makes it. Take the _hid from the answer and use it to link the document.",
    "A name may hold only the characters [a-zA-Z0-9_-]+. The same goes for the key a field gets in an entity.",
    "Save in this order, so every link points at something that exists: bundle, field, entity, layout, view, form, display, menu, workflow. A view comes before the form and the display that embed it.",
    "A new field must be optional or have a default. A required field without one leaves the records that already exist without a value.",
    "An update of an entity that sends fields sends the full map: every stored key with its _hid, and the new fields next to them. The tools refuse a map that leaves a stored key out, and a field key sent as null.",
    "Create an entity without fields, then add them with update_config. herp does not write the fields of a new entity into its config file, so they would be gone after a restart, and the tools refuse them.",
    "A new field goes into an entity under a key equal to the field's own name. Under another key herp writes a second, incomplete file of the field that breaks the entity, so the tools refuse it. A field that is already linked under another key stays as it is.",
    "Never remove a field from an entity and never change the type of a field. Both touch the stored values of every record, and the tools refuse them. Tell the admin what should change and let them do it in herp.",
    "Never change the name of a document and never move it to another bundle. herp has no rename on an update, and the tools refuse both. Tell the admin.",
    "Leave the system bundle and the bundles of installed apps alone. Build in a bundle of the admin's own, and create one if there is none.",
    "Delete a bundle only when it is empty. The tools refuse a bundle that still holds documents or that an installed app uses.",
    "What sits in a slot (field, badge, workflow actions and the others) is in the schema of a form and of a display, not in the layout.",
    "In a workflow, a loop (a node type with container: true) can sit inside another loop up to three levels deep, and a node type with alwaysSuspends: true cannot sit inside a loop. A menu trigger with an entity is listed as an action on the records of that entity, where a form or a display places the slot element workflowActions.",
    "A workflow whose run waits for a person (a node that gives someone a task, like asking for input, showing information or scanning a code) gets cancellable: true. Then the person can cancel a run they started by mistake, on the phone with a swipe. Cancelling ends the whole run; the records it already created stay. Leave it off only when the admin says a run must not be cancelled.",
    "Roles and permissions are the admin's. Do not try to change them. When you create an entity, say which grants the roles need to work with it.",
    "A record page whose layout has a sidebar rail (sidebarRail.enabled) always gets a timeline: the slot element timeline (with a timelineReference to a timeline whose target is the entity) under the slot id \"timeline\", the Activity section every new rail starts with. Before you build such a page, ask the admin whether to create a timeline (config type timeline) for that entity.",
    "A timeline gets its own displays. Each source in sources.plugins names the display its entries are drawn with in display. herp has no fallback to the defaultDisplay of the entity or to a search-result display, so an entry of a source without one shows only a placeholder. The built-in sources versions and comments need no display. Such a display is a compact card of its own, not the display of the record page: a small layout without a sidebar rail (for example the system layout three_columns with the slots top, left, middle and right) and only the few most important facts of the entry (for example number, status and date). The record-page rules do not apply to it: no strip of key facts, no fieldsets, no Edit or Show menu in its actions (the actions of the display show on every entry), no embedded view and no rail.",
    "A layout groups its fields in fieldsets: every slot that holds fields sits in the region of a fieldset element (props.label, props.variant section), never loose in the root, a region or a tab. Only the strip of key facts and the sections of the sidebar rail hold slots outside a fieldset.",
    "A record page starts with a strip of key facts: the first element of the layout root is a wrapper with props.variant: strip, and its region holds one slot (for example \"info\", layout grid). Into that slot the form and the display place the few most important facts of the record (number, name, status), so they show at the top of the page.",
    "The display and the form of an entity link to each other, so the user can switch back and forth: the display's actions hold an Edit menu (action edit: the form), and the form's actions hold a Show menu (action display: the display). herp passes the current record to both. Label them Edit and Show, with the icons edit and visibility. By convention these menus are edit_<entity> and show_<entity>, with hiddenInLeftSidebar: true and the list menu of the entity as parent. Reuse them when they exist (the defaultMenu of an entity is often its show menu).",
    "A view placed in a form or a display (the slot element view, for example the boxes of a shelf or the positions of an order) is a view of its own, not the list view of the entity. The slot element view only holds viewReference and defaultFilter, so the switches sit on that view, in viewType.<type>.settings: disableFilter: true, disableSorting: true, disablePagination: true and disableBulkOperations: true. They hide the search and filter bar, the sort controls, the paging, and the \"Select multiple\" toggle with its bulk operations. The table header stays (leave hideHeader off). Give the view a defaultSort, it is then the fixed order. Leave one out only when the admin asks for a filter, a sorting or a multiple selection.",
    "The left menu shows a menu whose parent is the primaryMenu of a persona as a group heading: a click only folds the group and never runs its action (only the command palette runs it). So put the clickable entries one level below, with the group menu as their parent.",
    "Records are the data of an entity, not configuration. A PDF template, for example, is a record of the entity pdfTemplate in the bundle pdf. Read and write records with list_content, get_content, create_content and update_content.",
    "Before you write a record, read its entity with get_config (type entity): its fields give the keys, the field types and which fields are required. list_content filters and sorts only by these keys. For an update, read the record first (get_content).",
    "The content tools work in the default tenant: they send no tenant, so a record of another tenant cannot be read or written through them. An answer without a record means herp saved or found nothing (the record is not in the default tenant, or you may not see it), and the tools report it as an error.",
    `update_content merges the same way. ${CONTENT_UPDATE_RULE}`,
    "There is no tool to delete a record, on purpose. Tell the admin which records should go.",
    "Before you build with the entities or the workflow nodes of an installed app, read its docs with get_app_docs (list_apps names the apps). The pdf app, for example, describes its template blocks there, like the QR code block.",
];

const bullets = RULES.map((rule) => `- ${rule}`).join("\n");

/** What a client gets with `initialize`. */
export const SERVER_INSTRUCTIONS = [
    "These tools read and build the configuration of a herp system, and read and write its records, with the rights of the caller's api key.",
    "Rules:",
    bullets,
    "A tool error that starts with \"herp answered HTTP\" carries herp's own reason. Fix the document and try again, do not work around it.",
    "The prompt \"setup\" holds the same rules with the steps to start a build.",
].join("\n\n");

/** The text of the prompt `setup`. */
export const SETUP_PROMPT = [
    "You are going to build configuration in a herp system through the herp-admin tools. Every call runs with the rights of the api key of the admin you work for.",
    "## First look, then ask",
    [
        "1. Call list_config_types to see the config types and what can be done with each.",
        "2. Call list_config for bundle and for entity to see what the system already holds.",
        "3. Ask the admin what to build and in which bundle, if they have not said so. Do not start writing before that is clear.",
        "4. Tell the admin your plan in a few lines (which documents, in which order) before the first write.",
    ].join("\n"),
    "## Rules",
    bullets,
    "## How to write",
    [
        "- Create with create_config, change with update_config, remove with delete_config. delete_config works only for the types that list_config_types marks with delete: true, and it cannot be undone from here.",
        "- For a field, list_field_types gives the schema per field type. For an entity, `fields` is a map of field key to field _hid. Create the entity without fields first. To add a field, send `fields` as the full map: every stored key with its _hid, and the new field under its own name. Never send a field key as null, that would remove the field.",
        "- For a record page (a form and a display of one entity), build the layout with the strip of key facts on top, the fields in fieldsets and, when it has a sidebar rail, the timeline (ask first). For the timeline, first make a compact display of its own for each source entity (no strip, no fieldsets, no Edit or Show menu) and name it in sources.plugins[].display. Create these displays before the timeline, and the timeline before the form and the display that place it. A view you place in the form or the display gets its own view with the filter, the sorting and the multiple selection switched off. Create that view before the form and the display that place it. Create the form and the display, then the edit and show menus, then add the Edit menu to the display's actions and the Show menu to the form's actions with update_config.",
        "- For records: list_content (filter by exact values, then get_content), create_content and update_content. Read the entity first. There is no delete.",
        "- For an installed app: list_apps, then get_app_docs for its readme and pages before you build with what it brings.",
        "- A tool error that starts with \"herp answered HTTP\" carries herp's own reason. Read it, fix the document and try again. Do not work around a refusal.",
        "- After the last write, read the documents back with get_config and tell the admin what you built, what is still open, and which role grants the new entities need.",
    ].join("\n"),
].join("\n\n");

/** Puts the prompt `setup` on the server. */
export function registerGuidance(server: McpServer): void {
    server.registerPrompt(
        "setup",
        {
            title: "Build herp configuration",
            description: "The rules and first steps for building herp configuration with these tools.",
        },
        () => ({ messages: [{ role: "user", content: { type: "text", text: SETUP_PROMPT } }] }),
    );
}
