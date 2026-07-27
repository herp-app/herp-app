import type { IWorkflowUserForm } from "herp-types";
import type { ISchema } from "../../schemas/ISchema.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import WorkflowTaskService from "./WorkflowTaskService.js";

/**
 * Submission validation over the two accepted `formSchema` shapes:
 *   - legacy: a plain map of embedded field definitions,
 *   - blob:   the inline designer's IWorkflowUserForm (flat fields +
 *             synthetic-entity form) — validated against the hydrated
 *             entity fields (v1 contract, see workflowUserFormSchema).
 */
describe("WorkflowTaskService.validateSubmission", () => {

    const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

    function legacySchema(): ISchema {
        return {
            quantity: { ...ConfigurationGenerator.fields.fieldNumber(), name: "quantity", label: "Quantity" },
            note: { ...ConfigurationGenerator.fields.fieldString(), name: "note", label: "Note", optional: true },
        } as unknown as ISchema;
    }

    function blobSchema(): IWorkflowUserForm {
        const quantity = {
            ...ConfigurationGenerator.fields.fieldNumber(),
            _hid: "Field__number.6a00000000000000000000f0",
            name: "quantity",
            label: "Quantity",
        };
        const note = {
            ...ConfigurationGenerator.fields.fieldString(),
            _hid: "Field__string.6a00000000000000000000f1",
            name: "note",
            label: "Note",
            optional: true,
        };
        return {
            fields: [quantity, note],
            form: {
                _hid: "Form.workflowUserForm",
                type: "form",
                bundle: BUNDLE,
                name: "workflowUserForm",
                label: "User input form",
                entity: {
                    _hid: "Entity.workflowUserForm",
                    type: "entity",
                    bundle: BUNDLE,
                    name: "workflowUserForm",
                    label: "Form fields",
                    // Flat blob shape: names → hid strings into `fields`.
                    fields: { quantity: String(quantity._hid), note: String(note._hid) },
                },
                layouts: [],
            },
            widgets: [],
        } as unknown as IWorkflowUserForm;
    }

    const service = () => WorkflowTaskService.getInstance();

    it("validates a submission against the legacy plain field map", () => {
        const validated = service().validateSubmission(legacySchema(), { quantity: 5, note: "ok" });
        expect(validated).toEqual({ quantity: 5, note: "ok" });
    });

    it("rejects a legacy submission missing a required field", () => {
        expect(() => service().validateSubmission(legacySchema(), { note: "no quantity" })).toThrow();
    });

    it("validates a submission against the designer blob (hydrated flat fields)", () => {
        const validated = service().validateSubmission(blobSchema(), { quantity: 7 });
        expect(validated).toEqual({ quantity: 7 });
    });

    it("rejects a blob submission missing a required field", () => {
        expect(() => service().validateSubmission(blobSchema(), { note: "no quantity" })).toThrow();
    });

    it("fails loudly on a broken blob (entity field references a missing field)", () => {
        const blob = blobSchema();
        (blob.form.entity as unknown as { fields: Record<string, string> }).fields.ghost = "Field__string.missing";
        expect(() => service().validateSubmission(blob, { quantity: 1 })).toThrow(/broken/);
    });

    it("fails loudly on an unreadable formSchema value", () => {
        const unreadable = { fields: "not-an-array", form: 42 } as unknown as ISchema;
        expect(() => service().validateSubmission(unreadable, {})).toThrow(/unreadable/);
    });

    // Regression: the inline designer mints READABLE hids
    // (`Field.workflow_<suffix>`), not ObjectId-based ones — building the
    // validation Field instances must not parse them (BSONError).
    it("validates a blob whose fields carry designer-minted readable hids", () => {
        const blob = blobSchema();
        blob.fields = blob.fields.map((field, index) => ({ ...field, _hid: `Field.workflow_x${index}` }));
        (blob.form.entity as unknown as { fields: Record<string, string> }).fields = {
            quantity: "Field.workflow_x0",
            note: "Field.workflow_x1",
        };
        const validated = service().validateSubmission(blob, { quantity: 3, note: "ok" });
        expect(validated).toEqual({ quantity: 3, note: "ok" });
    });
});
