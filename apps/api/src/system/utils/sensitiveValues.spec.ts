import TestSetup from "../../../test/TestSetup.js";
import userDevicesLoggedInSystemConfiguration from "../user/UserDevicesLoggedInSystemConfigurations.js";
import SchemaService from "../schemas/SchemaService.js";
import type { IValues } from "../fields/BaseCollection.js";
import { assertCoreCredentialsSensitive, changedSensitivePaths, sensitivePaths, sensitiveValuePaths } from "./sensitiveValues.js";

const USER = "Content__system__users.6a0c33d84e5a9e3f1c2b7d10";
const AUTHOR = "Content__system__users.6a0c33d84e5a9e3f1c2b7d14";

describe("sensitiveValues: the shipped credential fields are flagged sensitive", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        // The test setup leaves out the device sessions; bootstrap registers them like this.
        userDevicesLoggedInSystemConfiguration();
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("passes the boot assertion on the core's own system configurations", () => {
        expect(() => assertCoreCredentialsSensitive()).not.toThrow();
    });

    it("names exactly the credential of each core entity", () => {
        const pathsOf = (schemaName: string) => {
            const schema = SchemaService.getInstance().getSchemaGeneric(schemaName);
            return schema ? sensitivePaths(schema).map((path) => path.join(".")) : undefined;
        };

        expect(pathsOf("Content__system__users")).toEqual(["password"]);
        expect(pathsOf("Content__system__userApiKeys")).toEqual(["secret"]);
        expect(pathsOf("Content__system__userDevicesLoggedIn")).toEqual(["refreshToken"]);
    });

    it("names the credentials a write changed, of the record itself only", () => {
        const users = SchemaService.getInstance().getSchemaGeneric("Content__system__users");
        const before: IValues = { _hid: USER, password: "old", realName: "Ada" };
        const after: IValues = { _hid: USER, password: "new", realName: "Ada Lovelace", manager: { _hid: AUTHOR, password: "other" } };

        expect(changedSensitivePaths(users, before, after)).toEqual(["password"]);
        expect(changedSensitivePaths(users, undefined, after)).toEqual(["password"]);
        expect(changedSensitivePaths(users, before, { ...before, realName: "Ada Lovelace" })).toEqual([]);
        expect(changedSensitivePaths(undefined, before, after)).toEqual([]);
    });

    it("finds the credentials of populated documents by the type their own _hid names, a _hid without an id included", () => {
        const values: IValues = {
            _hid: "Content__shop__orders.6a0c33d84e5a9e3f1c2b7d11",
            author: { _hid: AUTHOR, realName: "Ada", password: "hash" },
            namedByType: { _hid: "Content__system__users", password: "hash" },
        };

        expect(sensitiveValuePaths(undefined, values)).toEqual([["author", "password"], ["namedByType", "password"]]);
    });
});
