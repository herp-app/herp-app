import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateFieldState, schemaRunner } from "./index.js";
import type { FormFieldStates, IFormFieldState } from "../IForm.js";
import type { IField } from "../IFields.js";
import type { ISchema } from "../ISchema.js";
import type { IValues } from "../general.js";

/**
 * @file Spec of the shared form-state generation (generateFieldState / schemaRunner): the state
 * every field, document, block and list gets from the value a form is opened with. Defaults fill
 * a value that is not there (undefined) — never one cleared on purpose (null), at the top level,
 * in a document or in a list item — and the falsy defaults false and 0 fill like any other. An
 * empty text ('') is never a default, whatever the field type (a string included): it fills
 * nothing, while a stored '' is a value and stays.
 */

const makeField = (overrides: Partial<IField> & { _hid: string; fieldType: string; name: string; label: string }): IField => ({
    type: "field",
    bundle: "TestBundle",
    ...overrides,
} as IField);


describe("generateFieldState", () => {

    it("should create a default field state for a string field", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "string", name: "title", label: "Title" }),
            fieldName: "title",
            value: "Hello",
            path: [],
            renderedFieldsStates: fields,
        });

        assert.ok(fields.title);
        assert.equal(fields.title.value, "Hello");
        assert.equal(fields.title.initialValue, "Hello");
        assert.equal(fields.title.changed, false);
        assert.equal(fields.title.touched, false);
        assert.equal(fields.title.excluded, false);
        assert.deepEqual(fields.title.path, ["title"]);
        assert.deepEqual(fields.title.schemaPath, ["title"]);
        assert.deepEqual(fields.title.edits, []);
        assert.deepEqual(fields.title.focus, []);
    });


    it("should use defaultValue when value is undefined", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "string", name: "status", label: "Status", defaultValue: "draft" }),
            fieldName: "status",
            value: undefined,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.status.value, "draft");
        assert.equal(fields.status.initialValue, undefined);
    });


    it("should NOT seed an unresolved expression string default (edit-mode safety)", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "reference", name: "owner", label: "Owner", defaultValue: "{{context(currentUser:/currentUser)}}" }),
            fieldName: "owner",
            value: undefined,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.owner.value, undefined);
    });


    it("should NOT seed an unresolved expression default on a multiple field", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({
                _hid: "f1",
                fieldType: "multiple",
                name: "tenants",
                label: "Tenants",
                defaultValue: ["{{context(currentTenant:/currentTenant)}}"],
                items: makeField({ _hid: "i1", fieldType: "reference", name: "tenant", label: "Tenant" }),
            }),
            fieldName: "tenants",
            value: undefined,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.deepEqual(fields.tenants.value, []);
    });


    it("should ignore string defaultValue for number fields", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "number", name: "count", label: "Count", defaultValue: "{{index()}}" }),
            fieldName: "count",
            value: undefined,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.count.value, undefined);
    });


    it("should create document field state with excluded=true and recurse into sub-fields", () => {
        const fields: FormFieldStates = {};
        const docField = makeField({
            _hid: "f_doc",
            fieldType: "document",
            name: "address",
            label: "Address",
            fields: {
                street: makeField({ _hid: "f_street", fieldType: "string", name: "street", label: "Street" }),
                city: makeField({ _hid: "f_city", fieldType: "string", name: "city", label: "City" }),
            },
        });

        generateFieldState({
            field: docField,
            fieldName: "address",
            value: { street: "Main St", city: "Berlin" },
            path: [],
            renderedFieldsStates: fields,
        });

        // Document parent
        assert.ok(fields.address);
        assert.equal(fields.address.excluded, true);

        // Sub-fields
        assert.ok(fields["address.street"]);
        assert.equal(fields["address.street"].value, "Main St");
        assert.deepEqual(fields["address.street"].path, ["address", "street"]);
        assert.deepEqual(fields["address.street"].schemaPath, ["address", "fields", "street"]);
        assert.equal(fields["address.street"].excluded, false);

        assert.ok(fields["address.city"]);
        assert.equal(fields["address.city"].value, "Berlin");
    });


    it("should create multiple field state with array container and element states", () => {
        const fields: FormFieldStates = {};
        const multipleField = makeField({
            _hid: "f_tags",
            fieldType: "multiple",
            name: "tags",
            label: "Tags",
            items: makeField({ _hid: "f_tag", fieldType: "string", name: "tag", label: "Tag" }),
        });

        generateFieldState({
            field: multipleField,
            fieldName: "tags",
            value: ["alpha", "beta"],
            path: [],
            renderedFieldsStates: fields,
        });

        // Container
        assert.ok(fields.tags);
        assert.deepEqual(fields.tags.value, ["alpha", "beta"]);
        assert.deepEqual(fields.tags.path, ["tags"]);

        // Array elements
        assert.ok(fields["tags.0"]);
        assert.equal(fields["tags.0"].value, "alpha");
        assert.deepEqual(fields["tags.0"].path, ["tags", "0"]);
        assert.deepEqual(fields["tags.0"].schemaPath, ["tags", "items"]);

        assert.ok(fields["tags.1"]);
        assert.equal(fields["tags.1"].value, "beta");
    });


    it("should create block field state with selected and excluded blocks", () => {
        const fields: FormFieldStates = {};
        const blockField = makeField({
            _hid: "f_block",
            fieldType: "block",
            name: "content",
            label: "Content",
            fields: {
                text: makeField({
                    _hid: "f_text_doc",
                    fieldType: "document",
                    name: "text",
                    label: "Text Block",
                    fields: {
                        body: makeField({ _hid: "f_body", fieldType: "string", name: "body", label: "Body" }),
                    },
                }),
                image: makeField({
                    _hid: "f_image_doc",
                    fieldType: "document",
                    name: "image",
                    label: "Image Block",
                    fields: {
                        url: makeField({ _hid: "f_url", fieldType: "string", name: "url", label: "URL" }),
                    },
                }),
            },
        });

        generateFieldState({
            field: blockField,
            fieldName: "content",
            value: { text: { body: "Hello" } },
            path: [],
            renderedFieldsStates: fields,
        });

        // Block parent
        assert.ok(fields.content);
        assert.equal(fields.content.value, "text"); // selected block name
        assert.equal(fields.content.excluded, false);

        // Selected block's sub-fields should NOT be excluded
        assert.ok(fields["content.text"]);
        assert.ok(fields["content.text.body"]);
        assert.equal(fields["content.text.body"].excluded, false);

        // Unselected block should be excluded
        assert.ok(fields["content.image"]);
        assert.equal(fields["content.image"].excluded, true);
    });


    it("should handle nested path correctly", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "string", name: "name", label: "Name" }),
            fieldName: "name",
            value: "test",
            path: ["parent", "0"],
            schemaPath: ["parent", "items"],
            renderedFieldsStates: fields,
        });

        assert.ok(fields["parent.0.name"]);
        assert.equal(fields["parent.0.name"].value, "test");
        assert.deepEqual(fields["parent.0.name"].path, ["parent", "0", "name"]);
        assert.deepEqual(fields["parent.0.name"].schemaPath, ["parent", "items", "name"]);
    });


    it("should set showErrors from config", () => {
        const fields: FormFieldStates = {};
        const docField = makeField({
            _hid: "f_doc",
            fieldType: "document",
            name: "doc",
            label: "Doc",
            fields: {
                sub: makeField({ _hid: "f_sub", fieldType: "string", name: "sub", label: "Sub" }),
            },
        });

        generateFieldState({
            field: docField,
            fieldName: "doc",
            value: { sub: "val" },
            path: [],
            renderedFieldsStates: fields,
            config: { showErrors: true },
        });

        // Document fields use config.showErrors for errorShow
        assert.equal(fields.doc.errorShow, true);
    });

});


describe("schemaRunner", () => {

    it("should generate field states for all schema fields", () => {
        const schema: ISchema = {
            title: makeField({ _hid: "f1", fieldType: "string", name: "title", label: "Title" }),
            count: makeField({ _hid: "f2", fieldType: "number", name: "count", label: "Count" }),
        } as unknown as ISchema;

        const fields: FormFieldStates = {};
        schemaRunner({
            schema,
            values: { _hid: "", title: "Hello", count: 42 } as IValues,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.ok(fields.title);
        assert.equal(fields.title.value, "Hello");

        assert.ok(fields.count);
        assert.equal(fields.count.value, 42);
    });


    it("should generate field states even for fields without values", () => {
        const schema: ISchema = {
            title: makeField({ _hid: "f1", fieldType: "string", name: "title", label: "Title" }),
            description: makeField({ _hid: "f2", fieldType: "string", name: "description", label: "Description" }),
        } as unknown as ISchema;

        const fields: FormFieldStates = {};
        schemaRunner({
            schema,
            values: { _hid: "", title: "Hello" } as IValues,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.ok(fields.title);
        assert.equal(fields.title.value, "Hello");

        assert.ok(fields.description);
        assert.equal(fields.description.value, undefined);
    });


    it("should handle mixed schema with document and multiple fields", () => {
        const docField = makeField({
            _hid: "f_doc",
            fieldType: "document",
            name: "address",
            label: "Address",
            fields: {
                city: makeField({ _hid: "f_city", fieldType: "string", name: "city", label: "City" }),
            },
        });

        const multiField = makeField({
            _hid: "f_tags",
            fieldType: "multiple",
            name: "tags",
            label: "Tags",
            items: makeField({ _hid: "f_tag", fieldType: "string", name: "tag", label: "Tag" }),
        });

        const schema: ISchema = {
            name: makeField({ _hid: "f_name", fieldType: "string", name: "name", label: "Name" }),
            address: docField,
            tags: multiField,
        } as unknown as ISchema;

        const fields: FormFieldStates = {};
        schemaRunner({
            schema,
            values: {
                _hid: "",
                name: "Test",
                address: { city: "Berlin" },
                tags: ["a", "b"],
            } as IValues,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.name.value, "Test");
        assert.equal(fields.address.excluded, true);
        assert.equal(fields["address.city"].value, "Berlin");
        assert.deepEqual(fields.tags.value, ["a", "b"]);
        assert.equal(fields["tags.0"].value, "a");
        assert.equal(fields["tags.1"].value, "b");
    });

});


// ── Defaults: only a value that is not there takes one ────────────────

/**
 * A settings-like schema: a top-level optional string with a default, a document with a defaulted
 * sub-field, and a list of documents whose items carry a defaulted optional sub-field and falsy
 * defaults (false, 0).
 */
function defaultsSchema(): ISchema {
    return {
        proxyUrl: makeField({ _hid: "f_proxy", fieldType: "string", name: "proxyUrl", label: "Proxy", optional: true, defaultValue: "http://proxy:3128" }),
        smtp: makeField({
            _hid: "f_smtp",
            fieldType: "document",
            name: "smtp",
            label: "SMTP",
            optional: true,
            fields: {
                host: makeField({ _hid: "f_host", fieldType: "string", name: "host", label: "Host", optional: true, defaultValue: "mail" }),
                tls: makeField({ _hid: "f_tls", fieldType: "boolean", name: "tls", label: "TLS", optional: true, defaultValue: false }),
                port: makeField({ _hid: "f_port", fieldType: "number", name: "port", label: "Port", optional: true, defaultValue: 0 }),
            },
        }),
        targets: makeField({
            _hid: "f_targets",
            fieldType: "multiple",
            name: "targets",
            label: "Targets",
            optional: true,
            items: makeField({
                _hid: "f_target",
                fieldType: "document",
                name: "target",
                label: "Target",
                fields: {
                    url: makeField({ _hid: "f_url", fieldType: "string", name: "url", label: "Url" }),
                    via: makeField({ _hid: "f_via", fieldType: "string", name: "via", label: "Via", optional: true, defaultValue: "http://proxy:3128" }),
                    enabled: makeField({ _hid: "f_enabled", fieldType: "boolean", name: "enabled", label: "Enabled", optional: true, defaultValue: false }),
                    weight: makeField({ _hid: "f_weight", fieldType: "number", name: "weight", label: "Weight", optional: true, defaultValue: 0 }),
                },
            }),
        }),
    } as unknown as ISchema;
}

/** The state values of a schema opened with `values`, keyed by field path. */
function stateValues(schema: ISchema, values: Record<string, unknown>): Record<string, unknown> {
    const fields: FormFieldStates = {};
    schemaRunner({ schema, values: { _hid: "", ...values } as IValues, path: [], renderedFieldsStates: fields });
    return Object.fromEntries(Object.entries(fields).map(([path, state]: [string, IFormFieldState]) => [path, state.value]));
}

describe("generateFieldState defaults", () => {

    it("keeps an explicit null of a top-level leaf instead of filling its default", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "string", name: "proxyUrl", label: "Proxy", optional: true, defaultValue: "http://proxy:3128" }),
            fieldName: "proxyUrl",
            value: null,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.proxyUrl.value, null);
        assert.equal(fields.proxyUrl.initialValue, null);
    });

    it("keeps an explicit null of a boolean whose default is true", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "boolean", name: "active", label: "Active", optional: true, defaultValue: true }),
            fieldName: "active",
            value: null,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.active.value, null);
    });

    it("keeps an explicit null of a sub-field in a nested document", () => {
        const values = stateValues(defaultsSchema(), { smtp: { host: null, tls: null, port: null } });

        assert.equal(values["smtp.host"], null);
        assert.equal(values["smtp.tls"], null);
        assert.equal(values["smtp.port"], null);
    });

    it("keeps an explicit null of a list item's sub-field (all items share one definition)", () => {
        const values = stateValues(defaultsSchema(), {
            targets: [
                { url: "http://a", via: null, enabled: null, weight: null },
                { url: "http://b" },
            ],
        });

        // The cleared item stays cleared ...
        assert.equal(values["targets.0.url"], "http://a");
        assert.equal(values["targets.0.via"], null);
        assert.equal(values["targets.0.enabled"], null);
        assert.equal(values["targets.0.weight"], null);
        // ... while the item that never had the values takes the defaults.
        assert.equal(values["targets.1.via"], "http://proxy:3128");
        assert.equal(values["targets.1.enabled"], false);
        assert.equal(values["targets.1.weight"], 0);
    });

    it("still fills the default of a value that is not there (undefined), at every depth", () => {
        const values = stateValues(defaultsSchema(), { smtp: {}, targets: [{ url: "http://a" }] });

        assert.equal(values.proxyUrl, "http://proxy:3128");
        assert.equal(values["smtp.host"], "mail");
        assert.equal(values["targets.0.via"], "http://proxy:3128");
    });

    it("fills falsy defaults (false, 0) like any other", () => {
        const fields: FormFieldStates = {};
        const leaves: Array<[string, string, unknown]> = [
            ["enabled", "boolean", false],
            ["weight", "number", 0],
        ];
        for (const [name, fieldType, defaultValue] of leaves) {
            generateFieldState({
                field: makeField({ _hid: `f_${name}`, fieldType, name, label: name, optional: true, defaultValue }),
                fieldName: name,
                value: undefined,
                path: [],
                renderedFieldsStates: fields,
            });
        }

        assert.equal(fields.enabled.value, false);
        assert.equal(fields.weight.value, 0);
    });

    // An enumeration seeded with '' was submitted and refused ("must be one of …"), a date
    // seeded with '' is no date — and a text that has to be filled is not filled by ''.
    it("treats an empty text ('') as no default, for every leaf type, string included", () => {
        const fields: FormFieldStates = {};
        const leafTypes = ["string", "enumeration", "date", "boolean", "number", "reference"];
        for (const fieldType of leafTypes) {
            generateFieldState({
                field: makeField({ _hid: `f_${fieldType}`, fieldType, name: fieldType, label: fieldType, optional: true, defaultValue: "" }),
                fieldName: fieldType,
                value: undefined,
                path: [],
                renderedFieldsStates: fields,
            });
        }

        for (const fieldType of leafTypes) {
            assert.equal(fields[fieldType].value, undefined, fieldType);
        }
    });

    it("keeps a stored empty text: it is a value, only as a default it counts as none", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "string", name: "note", label: "Note", optional: true, defaultValue: "n/a" }),
            fieldName: "note",
            value: "",
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.note.value, "");
    });

    it("treats an empty text default of a list or a block as none: an empty list, no branch", () => {
        const listField = makeField({
            _hid: "f_tags",
            fieldType: "multiple",
            name: "tags",
            label: "Tags",
            defaultValue: "",
            items: makeField({ _hid: "f_tag", fieldType: "string", name: "tag", label: "Tag" }),
        });
        const blockField = makeField({
            _hid: "f_block",
            fieldType: "block",
            name: "content",
            label: "Content",
            defaultValue: "",
            fields: {
                text: makeField({
                    _hid: "f_text_doc",
                    fieldType: "document",
                    name: "text",
                    label: "Text",
                    fields: { body: makeField({ _hid: "f_body", fieldType: "string", name: "body", label: "Body" }) },
                }),
            },
        });
        const fields: FormFieldStates = {};
        generateFieldState({ field: listField, fieldName: "tags", value: undefined, path: [], renderedFieldsStates: fields });
        generateFieldState({ field: blockField, fieldName: "content", value: undefined, path: [], renderedFieldsStates: fields });

        assert.deepEqual(fields.tags.value, []);
        assert.equal(fields.content.value, undefined);
    });

    it("seeds a new list item without the empty text default of a sub-field", () => {
        const fields: FormFieldStates = {};
        const item = makeField({
            _hid: "f_target",
            fieldType: "document",
            name: "target",
            label: "Target",
            fields: {
                mode: makeField({ _hid: "f_mode", fieldType: "enumeration", name: "mode", label: "Mode", optional: true, defaultValue: "" }),
                via: makeField({ _hid: "f_via", fieldType: "string", name: "via", label: "Via", optional: true, defaultValue: "http://proxy:3128" }),
            },
        });
        generateFieldState({ field: item, value: "", path: ["targets", "0"], schemaPath: ["targets", "items"], renderedFieldsStates: fields });

        assert.equal(fields["targets.0.mode"].value, undefined);
        assert.equal(fields["targets.0.via"].value, "http://proxy:3128");
    });

    it("keeps a stored falsy value over a truthy default", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "boolean", name: "active", label: "Active", defaultValue: true }),
            fieldName: "active",
            value: false,
            path: [],
            renderedFieldsStates: fields,
        });
        generateFieldState({
            field: makeField({ _hid: "f2", fieldType: "number", name: "retries", label: "Retries", defaultValue: 3 }),
            fieldName: "retries",
            value: 0,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.active.value, false);
        assert.equal(fields.retries.value, 0);
    });

    it("treats a null default as no default", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "string", name: "title", label: "Title", defaultValue: null }),
            fieldName: "title",
            value: undefined,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.title.value, undefined);
    });

    it("still ignores a string default on a number field, also an empty one", () => {
        const fields: FormFieldStates = {};
        generateFieldState({
            field: makeField({ _hid: "f1", fieldType: "number", name: "count", label: "Count", defaultValue: "" }),
            fieldName: "count",
            value: undefined,
            path: [],
            renderedFieldsStates: fields,
        });

        assert.equal(fields.count.value, undefined);
    });

    it("seeds a new list item from its placeholder '' with every default of the item, falsy ones included", () => {
        const fields: FormFieldStates = {};
        const targets = defaultsSchema().targets;
        generateFieldState({
            field: targets.items as IField,
            value: "",
            path: ["targets", "0"],
            schemaPath: ["targets", "items"],
            renderedFieldsStates: fields,
        });

        assert.equal(fields["targets.0.url"].value, undefined);
        assert.equal(fields["targets.0.via"].value, "http://proxy:3128");
        assert.equal(fields["targets.0.enabled"].value, false);
        assert.equal(fields["targets.0.weight"].value, 0);
    });

    it("selects a block's default branch for a missing value or the '' placeholder, none for an explicit null", () => {
        const blockField = makeField({
            _hid: "f_block",
            fieldType: "block",
            name: "content",
            label: "Content",
            defaultValue: "text",
            fields: {
                text: makeField({
                    _hid: "f_text_doc",
                    fieldType: "document",
                    name: "text",
                    label: "Text",
                    fields: { body: makeField({ _hid: "f_body", fieldType: "string", name: "body", label: "Body" }) },
                }),
            },
        });
        const selected = (value: unknown): unknown => {
            const fields: FormFieldStates = {};
            generateFieldState({ field: blockField, fieldName: "content", value, path: [], renderedFieldsStates: fields });
            return fields.content.value;
        };

        assert.equal(selected(undefined), "text");
        assert.equal(selected(""), "text");
        assert.equal(selected(null), undefined);
    });

    it("shows a list cleared on purpose (null) empty instead of its default list", () => {
        const listField = makeField({
            _hid: "f_tags",
            fieldType: "multiple",
            name: "tags",
            label: "Tags",
            defaultValue: ["a", "b"],
            items: makeField({ _hid: "f_tag", fieldType: "string", name: "tag", label: "Tag" }),
        });
        const listValue = (value: unknown): unknown => {
            const fields: FormFieldStates = {};
            generateFieldState({ field: listField, fieldName: "tags", value, path: [], renderedFieldsStates: fields });
            return fields.tags.value;
        };

        assert.deepEqual(listValue(undefined), ["a", "b"]);
        assert.deepEqual(listValue(null), []);
    });

    it("keeps a document cleared on purpose (null) null; its sub-fields, not there, take their defaults", () => {
        const values = stateValues(defaultsSchema(), { smtp: null });

        assert.equal(values.smtp, null);
        assert.equal(values["smtp.host"], "mail");
        assert.equal(values["smtp.tls"], false);
        assert.equal(values["smtp.port"], 0);
    });

    it("create mode (nothing loaded) seeds every default; edit mode keeps what was loaded, nulls included", () => {
        const create = stateValues(defaultsSchema(), {});
        assert.equal(create.proxyUrl, "http://proxy:3128");
        assert.equal(create["smtp.host"], "mail");
        assert.equal(create["smtp.tls"], false);
        assert.equal(create["smtp.port"], 0);
        assert.deepEqual(create.targets, []);

        const edit = stateValues(defaultsSchema(), {
            proxyUrl: null,
            smtp: { host: "relay", tls: null, port: 25 },
            targets: [{ url: "http://a", via: null, enabled: true, weight: 2 }],
        });
        assert.equal(edit.proxyUrl, null);
        assert.equal(edit["smtp.host"], "relay");
        assert.equal(edit["smtp.tls"], null);
        assert.equal(edit["smtp.port"], 25);
        assert.equal(edit["targets.0.via"], null);
        assert.equal(edit["targets.0.enabled"], true);
        assert.equal(edit["targets.0.weight"], 2);
    });

});
