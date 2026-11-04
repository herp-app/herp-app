import _ from "lodash";
import { isHidOfType } from "herp-types";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema.js";
import { ValidationMode } from "../schemas/ISchema.js";
import { deepOmit } from "../utils/helper.js";

/**
 * @file Tests of FormCollaborationDataSchema. They cover its default values and how it checks the
 * rendered fields of a shared form room.
 */

describe("FormCollaborationDataSchema", () => {

    it("should return default values", () => {
        const schema = new FormCollaborationDataSchema();
        const values = schema.build({});

        expect(_.omit(values.cloneValues(), "_hid")).toEqual({
            collaborators: [],
            initialContent: {},
            renderedFields: {},
        });
        expect(isHidOfType(values.cloneValues()._hid.toString(), "FormCollaborationData")).toBeTruthy();
    });

    it("should validate renderedFields", () => {
        const schema = new FormCollaborationDataSchema();
        const renderedFields = {
            title: {
                changed: true,
                edits: [{
                    userId: "User.12345",
                }],
                error: null,
                errorShow: true,
                excluded: false,
                focus: [],
                initialValue: "Joe Doe",
                path: ["title"],
                schemaPath: ["title"],
                touched: true,
                value: "Jane Doe",
                field: {
                    type: "field",
                    fieldType: "string",
                }
            }
        };

        const values = schema.build({
            renderedFields,
        });

        const normalized = JSON.parse(JSON.stringify(values.cloneValues()));
        expect(deepOmit(normalized, ["_hid"])).toEqual({
            collaborators: [],
            initialContent: {},
            renderedFields,
        });
        expect(isHidOfType(values.cloneValues()._hid.toString(), "FormCollaborationData")).toBeTruthy();
    });

    it("should validate renderedFields without field property", () => {
        const schema = new FormCollaborationDataSchema();
        const renderedFields = {
            title: {
                changed: true,
                edits: [],
                errorShow: false,
                excluded: false,
                focus: [],
                initialValue: "Joe Doe",
                path: ["title"],
                schemaPath: ["title"],
                touched: true,
                value: "Jane Doe",
            }
        };

        const values = schema.build({
            renderedFields,
        });

        const normalized = JSON.parse(JSON.stringify(values.cloneValues()));
        expect(deepOmit(normalized, ["_hid"])).toEqual({
            collaborators: [],
            initialContent: {},
            renderedFields,
        });
    });

    it("should forward validationMode to renderedFields schema", () => {
        const schema = new FormCollaborationDataSchema();
        const renderedFields = {
            title: {
                changed: true,
                path: ["title"],
                schemaPath: ["title"],
                touched: false,
                errorShow: false,
            }
        };

        // In update mode, missing non-optional fields should not cause errors
        const values = schema.build(
            { renderedFields },
            undefined,
            { validationMode: ValidationMode.update }
        );

        const result = values.cloneValues().renderedFields as Record<string, any>;
        expect(result).toHaveProperty("title");
        expect(result.title.changed).toBe(true);
    });

    it("should reject invalid renderedFields type", () => {
        const schema = new FormCollaborationDataSchema();

        expect(() => schema.build({
            renderedFields: "invalid",
        })).toThrow("renderedFields not an object");
    });

    it("should handle collaborators", () => {
        const schema = new FormCollaborationDataSchema();
        const collaborators = [
            { user: { _hid: "User.123", email: "test@example.com" }, lastSeen: new Date() }
        ];

        const values = schema.build({ collaborators });

        const result = values.cloneValues().collaborators as any[];
        expect(result).toHaveLength(1);
        expect(result[0].user).toEqual(collaborators[0].user);
        expect(result[0].lastSeen).toBeDefined();
    });

    it("should handle initialContent", () => {
        const schema = new FormCollaborationDataSchema();
        const initialContent = { title: "Test" };

        const values = schema.build({ initialContent });

        expect(values.cloneValues().initialContent).toEqual(initialContent);
    });
});
