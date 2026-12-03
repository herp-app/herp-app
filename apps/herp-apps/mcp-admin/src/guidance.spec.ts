import { describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type HerpConnect from "herp-connect";
import { buildAdminServer } from "./adminServer.js";
import { SERVER_INSTRUCTIONS, SETUP_PROMPT } from "./guidance.js";

/**
 * @file Specs of the guidance of the admin server through a real MCP client: the instructions come
 * with `initialize`, the prompt `setup` is listed and returns its text, and both hold the rules
 * that keep a herp configuration and its stored values whole. Each rule is looked for by its own
 * wording, so the case of a rule goes red when that rule is taken out. This covers the rules for
 * the layout element schemas, for loops and for record actions as well, for the timeline of a rail,
 * for the group headings of a persona menu in the left menu, for lists in a field document, for
 * records (no delete, the merge rule with its list exceptions, the default tenant, an answer
 * without a record) and for the docs of an app. The design rules of a record page are checked too:
 * fields in fieldsets, a strip of key facts on top, an Edit and a Show button between display
 * and form, and an embedded view of its own without filter, sorting and multiple selection, with
 * the setup step that builds such a page. A timeline gets displays of its own: each source names
 * one, there is no fallback, and the record-page rules do not apply to such a compact card. The
 * entity rules are the full fields map on an update, a new field under its own name, and an
 * entity created without fields; the old wording that a field key may be left out is checked to
 * be gone.
 */

async function setup() {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "spec", version: "1.0.0" });
    await Promise.all([buildAdminServer({} as unknown as HerpConnect).connect(serverSide), client.connect(clientSide)]);
    return client;
}

/**
 * The rules the plan asks for, each as a text both guidance texts must hold. A pattern is the rule's
 * own wording, so it cannot match another rule or a tool name: a deleted rule turns its case red.
 */
const KEY_RULES: Array<[string, RegExp]> = [
    ["structure through config, logic in workflows", /Domain logic and automation go into workflows/],
    ["read the schema before writing", /read the schema of its type \(get_config_schema/],
    ["read the current document before writing", /for an update, the current document \(get_config\)/],
    ["an update keeps a top-level key that is left out", /A top-level key you leave out keeps its value/],
    ["below a sent key herp merges with the stored value", /Below a key you send, herp merges/],
    ["an entry is removed by sending it as null", /send that entry as null/],
    ["null does not clear every top-level key", /null on a top-level key clears it only where/],
    ["read back after an update that removes something", /read the document back/],
    ["never a hid on create", /Never send a _hid on create/],
    ["the name rule", /A name may hold only the characters \[a-zA-Z0-9_-\]\+/],
    ["the save order", /Save in this order.*bundle, field, entity, layout, view, form, display, menu, workflow/],
    ["new fields optional or with a default", /A new field must be optional or have a default/],
    ["never remove or retype a field", /Never remove a field from an entity and never change the type of a field/],
    ["an entity update sends the full fields map", /An update of an entity that sends fields sends the full map: every stored key with its _hid/],
    ["a new field is linked under its own name", /A new field goes into an entity under a key equal to the field's own name/],
    ["an entity is created without fields", /Create an entity without fields, then add them with update_config/],
    ["never rename or move a document", /Never change the name of a document and never move it to another bundle/],
    ["leave the system bundle and app bundles alone", /Leave the system bundle and the bundles of installed apps alone/],
    ["delete a bundle only when it is empty", /Delete a bundle only when it is empty/],
    ["read the layout element schemas for the parts of a layout", /for the parts of a layout get_layout_element_schemas/],
    ["what sits in a slot is in the form and display schema", /What sits in a slot .* is in the schema of a form and of a display/],
    ["loops nest three levels deep", /a loop \(a node type with container: true\) can sit inside another loop up to three levels deep/],
    ["no always suspending node inside a loop", /a node type with alwaysSuspends: true cannot sit inside a loop/],
    ["a workflow with tasks is cancellable", /A workflow whose run waits for a person .* gets cancellable: true/],
    ["cancelling keeps the records a run created", /Cancelling ends the whole run; the records it already created stay/],
    ["cancellable stays off only when the admin says so", /Leave it off only when the admin says/],
    ["a menu trigger with an entity is a record action",/A menu trigger with an entity is listed as an action on the records of that entity/],
    ["roles and permissions are the admin's", /Roles and permissions are the admin's/],
    ["a rail of a record page holds a timeline", /a sidebar rail .*always gets a timeline: the slot element timeline .*under the slot id "timeline"/],
    ["ask before creating a timeline", /ask the admin whether to create a timeline \(config type timeline\) for that entity/],
    ["a timeline gets its own displays", /A timeline gets its own displays\./],
    ["each timeline source names the display of its entries", /Each source in sources\.plugins names the display its entries are drawn with in display/],
    ["a timeline source has no fallback display", /herp has no fallback to the defaultDisplay of the entity or to a search-result display/],
    ["a timeline display is a compact card of its own", /a compact card of its own, not the display of the record page/],
    ["the record-page rules do not apply to a timeline display", /The record-page rules do not apply to it: no strip of key facts, no fieldsets, no Edit or Show menu in its actions/],
    ["a layout groups its fields in fieldsets", /A layout groups its fields in fieldsets: every slot that holds fields sits in the region of a fieldset element/],
    ["no loose fields in a layout", /never loose in the root, a region or a tab/],
    ["a record page starts with a key-facts strip", /A record page starts with a strip of key facts: the first element of the layout root is a wrapper with props\.variant: strip/],
    ["the form and the display fill the strip with the most important facts", /the form and the display place the few most important facts of the record/],
    ["the display has an Edit button to the form", /The display and the form of an entity link to each other.*the display's actions hold an Edit menu \(action edit: the form\)/],
    ["the form has a Show button to the display", /the form's actions hold a Show menu \(action display: the display\)/],
    ["the edit and show menus are hidden in the left menu and reused", /edit_<entity> and show_<entity>, with hiddenInLeftSidebar: true.*Reuse them when they exist/],
    ["an embedded view is a view of its own", /A view placed in a form or a display \(the slot element view.*\) is a view of its own, not the list view of the entity/],
    ["the slot element view has no switches for filter, sorting or selection", /The slot element view only holds viewReference and defaultFilter/],
    ["an embedded view hides filter, sorting, paging and multiple selection", /viewType\.<type>\.settings: disableFilter: true, disableSorting: true, disablePagination: true and disableBulkOperations: true/],
    ["an embedded view keeps its header", /The table header stays/],
    ["an embedded view keeps them only when the admin asks", /Leave one out only when the admin asks for a filter, a sorting or a multiple selection/],
    ["the left menu shows a top-level persona menu as a group heading", /The left menu shows a menu whose parent is the primaryMenu of a persona as a group heading/],
    ["the left menu never runs its action, entries go one level below", /never runs its action.*So put the clickable entries one level below/],
    ["in a field document a sent list replaces the stored list", /In a field document a sent list replaces the stored list whole/],
    ["records are not configuration", /Records are the data of an entity, not configuration/],
    ["read the entity before writing a record", /Before you write a record, read its entity with get_config \(type entity\)/],
    ["the merge rule of a record update", /update_content merges the same way/],
    ["a list inside a map entry of a record never gets shorter", /A list inside a map entry .*send the map entry as null first, then send it again/],
    ["records are read and written in the default tenant", /The content tools work in the default tenant/],
    ["an answer without a record is an error", /An answer without a record means herp saved or found nothing/],
    ["no record deletes", /There is no tool to delete a record, on purpose/],
    ["read an app's docs before building with it", /read its docs with get_app_docs/],
];

describe("the server instructions", () => {
    it("come with initialize", async () => {
        const client = await setup();

        expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
        expect(SERVER_INSTRUCTIONS.length).toBeGreaterThan(200);
    });

    it.each(KEY_RULES)("hold the rule: %s", (_rule, pattern) => {
        expect(SERVER_INSTRUCTIONS).toMatch(pattern);
    });

    it("do not claim that the action of a top-level persona menu never runs anywhere", () => {
        expect(SERVER_INSTRUCTIONS).not.toMatch(/its action is never run/);
    });

    it("name the setup prompt", () => {
        expect(SERVER_INSTRUCTIONS).toContain("setup");
    });
});

describe("the setup prompt", () => {
    it("is listed, without arguments", async () => {
        const client = await setup();

        const prompts = (await client.listPrompts()).prompts;

        expect(prompts.map((prompt) => prompt.name)).toEqual(["setup"]);
        expect(prompts[0].description).toBeTruthy();
        expect(prompts[0].arguments ?? []).toEqual([]);
    });

    it("returns its text as one user message", async () => {
        const client = await setup();

        const result = await client.getPrompt({ name: "setup" });

        expect(result.messages).toEqual([{ role: "user", content: { type: "text", text: SETUP_PROMPT } }]);
    });

    it.each(KEY_RULES)("holds the rule: %s", (_rule, pattern) => {
        expect(SETUP_PROMPT).toMatch(pattern);
    });

    it("names the tools to work with", () => {
        for (const tool of [
            "list_config_types", "list_config", "get_config", "get_config_schema", "list_field_types", "create_config", "update_config", "delete_config",
            "list_content", "get_content", "create_content", "update_content", "list_apps", "get_app_docs",
        ]) {
            expect(SETUP_PROMPT).toContain(tool);
        }
    });

    it("tells the model to ask the admin what to build first", () => {
        expect(SETUP_PROMPT).toMatch(/Ask the admin what to build/);
    });

    it("tells how to build a record page: fieldsets, the key-facts strip, the rail with its timeline, Edit and Show", () => {
        expect(SETUP_PROMPT).toMatch(/For a record page \(a form and a display of one entity\), build the layout with the strip of key facts on top, the fields in fieldsets/);
        expect(SETUP_PROMPT).toMatch(/A view you place in the form or the display gets its own view with the filter, the sorting and the multiple selection switched off/);
        expect(SETUP_PROMPT).toMatch(/then add the Edit menu to the display's actions and the Show menu to the form's actions with update_config/);
        expect(SETUP_PROMPT).toMatch(/For the timeline, first make a compact display of its own for each source entity .*and name it in sources\.plugins\[\]\.display/);
    });

    it("tells how to add a field to an entity: the full map with the new key under the field's name, never a key as null", () => {
        expect(SETUP_PROMPT).toMatch(/To add a field, send `fields` as the full map: every stored key with its _hid, and the new field under its own name/);
        expect(SETUP_PROMPT).toMatch(/Never send a field key as null/);
    });
});

describe("the old rule that an entity update may leave field keys out", () => {
    const OLD_WORDING: Array<[string, RegExp]> = [
        ["only the new key", /with only the new key/],
        ["the stored keys stay", /the stored keys stay/],
        ["a left out key keeps its field", /left out keeps its field|herp keeps every key that is not sent/],
    ];

    it.each(OLD_WORDING)("is gone from the instructions and the setup prompt: %s", (_what, pattern) => {
        expect(SERVER_INSTRUCTIONS).not.toMatch(pattern);
        expect(SETUP_PROMPT).not.toMatch(pattern);
    });
});
