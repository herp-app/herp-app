import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import { getFiltersForField } from "./FilterUtils.js";

describe("Filter Utils Tests", () => {


    it("should build an ISchema of a string field", async () => {
       const field = ConfigurationGenerator.fields.fieldString();
       const filter = getFiltersForField(field);

       expect(filter).toHaveProperty("$eq");
       expect(filter).toHaveProperty("$regex");
       expect(filter).toHaveProperty("$not");
       expect(filter).not.toHaveProperty("$exists");
    });

    it("should build an ISchema of a optional field with $exists", async () => {
       const field = ConfigurationGenerator.fields.fieldString();
       const filter = getFiltersForField({...field, optional: true});

       expect(filter).toHaveProperty("$exists");
    });


    it("should build an ISchema of a enumeration field", async () => {
       const field = ConfigurationGenerator.fields.fieldEnumeration();
       const filter = getFiltersForField(field);

       expect(filter).toHaveProperty("$eq");
       expect(filter).toHaveProperty("$in");
    });

    it("should build an ISchema of a form", async () => {
       const field = ConfigurationGenerator.fields.fieldEnumeration();
       const filter = getFiltersForField(field, "form");

       expect(filter).not.toHaveProperty("$eq");
       expect(filter).toHaveProperty("$in");
    });

});
