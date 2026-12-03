import { describe, expect, it } from "@jest/globals";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { IAppFile } from "herp-types/app";
import { parseConfigurations } from "herp-types/app";
import { CREATE_PARAMETER_TYPES } from "../mcpServers.js";

/**
 * @file Specs of the configuration the MCP app ships for the aiTask form: the order of the first
 * fields, the textareas of the description and of the note on a cut result, the condition that hides the content-only fields for a
 * workflow task, the field types the input fields of a create offer and the trigger selector. They
 * read the ymls as an install would, so a wrong hid or a missing part fails here and not in the
 * install review.
 */

type Config = Record<string, unknown>;

/** jest runs in the app folder, where the config folder lives. */
const CONFIG_ROOT = join(process.cwd(), "config");

const LABEL = "Field__string.0586521a9d9032e8cf7ec14a";
const TOOL_NAME = "Field__string.bd71986834dbeafb43f94589";
const TEXTAREA_TYPE = "FieldWidgetType.61b9e2a62bc24cb4aa9440e7";
const TRIGGER_SELECTOR_TYPE = "FieldWidgetType.6b0854b8f25980e1e2bb0c0a";
/** Target bundle, target entity, output fields and populate: a workflow task uses none of them. */
const CONTENT_ONLY = [
    "Field__reference.6ae9b9104dd2ddbe4947ef67",
    "Field__reference.6ae9b9106b6f870fd5836acc",
    "Field__multiple.9829e16f03ede4d17b82d23e",
    "Field__multiple.11d981888bbec6c8ffd21c5e",
];
/** Keys and values the core removed from forms, displays and views. */
const REMOVED_KEYS = ["defaultFieldDesign", "fieldDesign"];

/** Every yml file below a folder, with its name relative to the config root. */
function filesBelow(directory: string): Array<IAppFile> {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
            return filesBelow(path);
        }
        return entry.name.endsWith(".yml") ? [{ name: relative(CONFIG_ROOT, path), content: readFileSync(path, "utf8") }] : [];
    });
}

const configurations: Array<Config> = parseConfigurations(filesBelow(CONFIG_ROOT));

function isRecord(value: unknown): value is Config {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The configuration of a type with a name. */
function byName(type: string, name: string): Config {
    const found = configurations.find((configuration) => configuration.type === type && configuration.name === name);
    if (!found) {
        throw new Error(`no ${type} named "${name}" in the config folder`);
    }
    return found;
}

/** The field widget a field names as its input widget. */
function inputWidgetOf(fieldName: string): Config {
    const hid = byName("field", fieldName).defaultInputWidget;
    const found = configurations.find((configuration) => configuration.type === "fieldWidget" && configuration._hid === hid);
    if (!found) {
        throw new Error(`field "${fieldName}" names no field widget of the config folder: ${String(hid)}`);
    }
    return found;
}

/** The slot placements of the task form, in order. */
function placements(): Array<Config> {
    const layouts = byName("form", "aiTaskForm").layouts;
    return (Array.isArray(layouts) ? layouts : []).flatMap((layout) => (isRecord(layout) && Array.isArray(layout.slots) ? layout.slots.filter(isRecord) : []));
}

/** The field a placement shows. */
function fieldOfPlacement(placement: Config): unknown {
    return isRecord(placement.element) && isRecord(placement.element.field) ? placement.element.field.fieldReference : undefined;
}

/** Every key and every text value below a value, to look for removed options. */
function keysAndTexts(value: unknown, key = ""): Array<string> {
    if (Array.isArray(value)) {
        return value.flatMap((item) => keysAndTexts(item, key));
    }
    if (isRecord(value)) {
        return Object.entries(value).flatMap(([name, child]) => [name, ...keysAndTexts(child, name)]);
    }
    return typeof value === "string" ? [`${key}: ${value}`] : [];
}

describe("the task form", () => {

    it("asks for the label before the tool name that is made from it", () => {
        const shown = placements().map(fieldOfPlacement);

        expect(shown.indexOf(LABEL)).toBeGreaterThanOrEqual(0);
        expect(shown.indexOf(LABEL)).toBeLessThan(shown.indexOf(TOOL_NAME));
    });

    it("hides the content-only fields for a workflow task, with one condition for both shapes of the kind", () => {
        const filters = CONTENT_ONLY.map((hid) => {
            const placement = placements().find((candidate) => fieldOfPlacement(candidate) === hid);
            const condition = placement && isRecord(placement.condition) ? placement.condition : {};
            return typeof condition.filter === "string" ? (JSON.parse(condition.filter) as unknown) : undefined;
        });

        const expected = { _hid: "", fields: { $nor: [{ kind: { $eq: "workflow" } }, { "kind.workflow": { $exists: true } }] } };
        expect(filters).toEqual([expected, expected, expected, expected]);
    });

    it("gates no other placement", () => {
        const gated = placements().filter((placement) => "condition" in placement).map(fieldOfPlacement);

        expect(gated).toEqual(CONTENT_ONLY);
    });
});

describe("the input widgets", () => {

    it("gives the description a textarea of the app", () => {
        const widget = inputWidgetOf("aiTaskDescription");

        expect(widget.widgetType).toBe(TEXTAREA_TYPE);
        expect(widget.configuration).toEqual({ autoResize: true, minRows: 3, maxRows: 12 });
    });

    it("gives the note of a cut result a small textarea, in search and in list", () => {
        const widget = inputWidgetOf("aiTaskResultNote");
        const note = byName("field", "aiTaskResultNote")._hid;
        const fieldsOf = (name: string) => {
            const fields = byName("field", name).fields;
            return isRecord(fields) ? fields : {};
        };

        expect(widget.widgetType).toBe(TEXTAREA_TYPE);
        expect(widget.configuration).toEqual({ autoResize: true, minRows: 2, maxRows: 6 });
        expect(byName("field", "aiTaskResultNote").optional).toBe(true);
        expect(fieldsOf("aiTaskSearch").resultNote).toBe(note);
        expect(fieldsOf("aiTaskList").resultNote).toBe(note);
    });

    it("offers a create only the field types its tool can take", () => {
        const widget = inputWidgetOf("aiTaskInputFields");

        expect(isRecord(widget.configuration) ? widget.configuration.fieldTypes : undefined).toEqual([...CREATE_PARAMETER_TYPES]);
        // Reading paths stay unfiltered: a path may walk through any field.
        expect(inputWidgetOf("aiTaskOutputFields").configuration).toEqual({ entityField: "/targetEntity", paths: true });
    });

    it("picks the trigger of a workflow task from the chosen workflow", () => {
        const widget = inputWidgetOf("aiTaskWorkflowTrigger");

        expect(widget.widgetType).toBe(TRIGGER_SELECTOR_TYPE);
        expect(widget.configuration).toEqual({ workflowField: "workflow", source: "manual" });
        // The sibling the widget reads is the key of the workflow reference in the same document.
        expect(Object.keys(isRecord(byName("field", "aiTaskWorkflow").fields) ? (byName("field", "aiTaskWorkflow").fields as Config) : {})).toContain("workflow");
    });

    it("resolves every input widget a field names inside the config folder", () => {
        const widgets = new Set(configurations.filter((configuration) => configuration.type === "fieldWidget").map((configuration) => configuration._hid));
        const named = configurations.filter((configuration) => configuration.type === "field" && "defaultInputWidget" in configuration);

        expect(named.length).toBeGreaterThan(0);
        expect(named.filter((field) => !widgets.has(field.defaultInputWidget)).map((field) => field.name)).toEqual([]);
    });
});

describe("the configuration as a whole", () => {

    it("gives every configuration its own hid", () => {
        const hids = configurations.map((configuration) => configuration._hid);

        expect(new Set(hids).size).toBe(hids.length);
    });

    it("carries no option the core removed", () => {
        const found = configurations.flatMap((configuration) =>
            keysAndTexts(configuration)
                .filter((entry) => REMOVED_KEYS.includes(entry) || entry === "frame: none")
                .map((entry) => `${String(configuration.name)}: ${entry}`),
        );

        expect(found).toEqual([]);
    });
});
