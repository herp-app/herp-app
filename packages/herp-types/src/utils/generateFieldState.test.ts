import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateFieldState, schemaRunner } from "./index.js";
import type { FormFieldStates, IFormFieldState } from "../IForm.js";
import type { IField } from "../IFields.js";
import type { ISchema } from "../ISchema.js";
import type { IValues } from "../general.js";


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
        });
        (docField as any).fields = {
            street: makeField({ _hid: "f_street", fieldType: "string", name: "street", label: "Street" }),
            city: makeField({ _hid: "f_city", fieldType: "string", name: "city", label: "City" }),
        };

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
        });
        (multipleField as any).items = makeField({ _hid: "f_tag", fieldType: "string", name: "tag", label: "Tag" });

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
        });
        (blockField as any).fields = {
            text: makeField({
                _hid: "f_text_doc",
                fieldType: "document",
                name: "text",
                label: "Text Block",
            }),
            image: makeField({
                _hid: "f_image_doc",
                fieldType: "document",
                name: "image",
                label: "Image Block",
            }),
        };
        // Add sub-fields to text block
        ((blockField as any).fields.text as any).fields = {
            body: makeField({ _hid: "f_body", fieldType: "string", name: "body", label: "Body" }),
        };
        // Add sub-fields to image block
        ((blockField as any).fields.image as any).fields = {
            url: makeField({ _hid: "f_url", fieldType: "string", name: "url", label: "URL" }),
        };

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
        });
        (docField as any).fields = {
            sub: makeField({ _hid: "f_sub", fieldType: "string", name: "sub", label: "Sub" }),
        };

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
        });
        (docField as any).fields = {
            city: makeField({ _hid: "f_city", fieldType: "string", name: "city", label: "City" }),
        };

        const multiField = makeField({
            _hid: "f_tags",
            fieldType: "multiple",
            name: "tags",
            label: "Tags",
        });
        (multiField as any).items = makeField({ _hid: "f_tag", fieldType: "string", name: "tag", label: "Tag" });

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
