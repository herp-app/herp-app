import { jest } from "@jest/globals";
import type { IWorkflowUserForm } from "herp-types";
import type { ISchema } from "../../schemas/ISchema.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";

/**
 * @file Submission validation over the two accepted `formSchema` shapes:
 *   - legacy: a plain map of embedded field definitions,
 *   - blob:   the inline designer's IWorkflowUserForm (flat fields +
 *             synthetic-entity form) — validated against the hydrated
 *             entity fields (v1 contract, see workflowUserFormSchema).
 * A submission runs the preparation pass like a write, so time values get the zone of the
 * given tenant, else of the default tenant. The tenant zones come from a mocked TenantService.
 */

const TENANT_BERLIN = "Content__system__tenants.6b0602809423629940d313c7";
const TENANT_DEFAULT = "Content__system__tenants.6b060280b177f93ffd8386bd";

/** The zones the mocked TenantService knows. No hid means the default tenant. */
const tenantZones: Record<string, string | undefined> = {
    [TENANT_BERLIN]: "Europe/Berlin",
    [TENANT_DEFAULT]: "Pacific/Auckland",
};
const getTimeZone = jest.fn(async (hid?: string): Promise<string | undefined> => tenantZones[hid ?? TENANT_DEFAULT]);

jest.unstable_mockModule("../../tenants/TenantService.js", () => ({
    default: { getInstance: () => ({ getTimeZone }) },
}));

const { default: WorkflowTaskService } = await import("./WorkflowTaskService.js");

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

    const app = () => WorkflowTaskService.getInstance();

    it("validates a submission against the legacy plain field map", async () => {
        const validated = await app().validateSubmission(legacySchema(), { quantity: 5, note: "ok" });
        expect(validated).toEqual({ quantity: 5, note: "ok" });
    });

    it("rejects a legacy submission missing a required field", async () => {
        await expect(app().validateSubmission(legacySchema(), { note: "no quantity" })).rejects.toThrow();
    });

    it("validates a submission against the designer blob (hydrated flat fields)", async () => {
        const validated = await app().validateSubmission(blobSchema(), { quantity: 7 });
        expect(validated).toEqual({ quantity: 7 });
    });

    it("rejects a blob submission missing a required field", async () => {
        await expect(app().validateSubmission(blobSchema(), { note: "no quantity" })).rejects.toThrow();
    });

    it("fails loudly on a broken blob (entity field references a missing field)", async () => {
        const blob = blobSchema();
        (blob.form.entity as unknown as { fields: Record<string, string> }).fields.ghost = "Field__string.missing";
        await expect(app().validateSubmission(blob, { quantity: 1 })).rejects.toThrow(/broken/);
    });

    it("fails loudly on an unreadable formSchema value", async () => {
        const unreadable = { fields: "not-an-array", form: 42 } as unknown as ISchema;
        await expect(app().validateSubmission(unreadable, {})).rejects.toThrow(/unreadable/);
    });

    // Regression: the inline designer mints READABLE hids
    // (`Field.workflow_<suffix>`), not ObjectId-based ones — building the
    // validation Field instances must not parse them (BSONError).
    it("validates a blob whose fields carry designer-minted readable hids", async () => {
        const blob = blobSchema();
        blob.fields = blob.fields.map((field, index) => ({ ...field, _hid: `Field.workflow_x${index}` }));
        (blob.form.entity as unknown as { fields: Record<string, string> }).fields = {
            quantity: "Field.workflow_x0",
            note: "Field.workflow_x1",
        };
        const validated = await app().validateSubmission(blob, { quantity: 3, note: "ok" });
        expect(validated).toEqual({ quantity: 3, note: "ok" });
    });

    describe("time values get the zone of the tenant", () => {

        function timeSchema(): ISchema {
            return {
                range: { ...ConfigurationGenerator.fields.fieldString(), fieldType: "dateRange", name: "range", label: "Range" },
                day: { ...ConfigurationGenerator.fields.fieldString(), fieldType: "dateOnly", name: "day", label: "Day", optional: true },
            } as unknown as ISchema;
        }

        const timed = { startLocal: "2026-12-01T09:00", endLocal: "2026-12-01T10:00" };

        it("gives a timed dateRange without a zone the zone of the default tenant", async () => {
            const validated = await app().validateSubmission(timeSchema(), { range: timed });
            expect(validated.range).toMatchObject({
                timeZone: "Pacific/Auckland",
                start: new Date("2026-11-30T20:00:00.000Z"),
            });
        });

        it("gives a timed dateRange without a zone the zone of the tenant it is given", async () => {
            const validated = await app().validateSubmission(timeSchema(), { range: timed }, TENANT_BERLIN);
            expect(validated.range).toMatchObject({
                timeZone: "Europe/Berlin",
                start: new Date("2026-12-01T08:00:00.000Z"),
            });
        });

        it("cuts a moment in a dateOnly field to its day in the zone of the tenant", async () => {
            const validated = await app().validateSubmission(timeSchema(), { range: timed, day: "2026-11-23T23:30:00Z" }, TENANT_BERLIN);
            expect(validated.day).toBe("2026-11-24");
        });

        it("hands the tenant through validateTaskSubmission", async () => {
            const validated = await app().validateTaskSubmission({ formSchema: timeSchema() }, { range: timed }, TENANT_BERLIN);
            expect(validated.range).toMatchObject({ timeZone: "Europe/Berlin" });
        });
    });
});
