import { omit } from "lodash";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema.js";
import { deepOmit } from "../utils/helper.js";

describe("FormCollaborationDataSchema", () => {

    it("should return default values", () => {
        const schema = new FormCollaborationDataSchema();
        const values = schema.build({});

        expect(omit(values.getValuesSave(), "_hid")).toEqual({
            collaborators: [],
            initialValues: {},
            renderedFields: {},
        });
        expect(values.getValuesSave()._hid.toString().startsWith("FormCollaborationData.")).toBeTruthy();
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
                hid: "Field__string.6278e9e7577d524aeb1675f8",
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

        expect(deepOmit(values.getValuesSave(), ["_hid"])).toEqual({
            collaborators: [],
            initialValues: {},
            renderedFields,
        });
        expect(values.getValuesSave()._hid.toString().startsWith("FormCollaborationData.")).toBeTruthy();
    });
});