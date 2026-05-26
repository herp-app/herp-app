import BaseCollection from "./BaseCollection.js";
import Schema from "../schemas/Schema.js";

describe("Tests for BaseCollection", () => {

    const initialValues = {
        text: "John",
        done: false,
    };

    const schema = new Schema("BaseCollection").load({
        text: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"},
        done: { type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "boolean", label: "Done"},
    });




    it("should return values", () => {
        const collection = new BaseCollection(initialValues, schema);

        expect(collection.values).toEqual(initialValues);
    });
});