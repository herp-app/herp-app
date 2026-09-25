import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import PermissionResolver from "./PermissionResolver.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";

// Touch the generator so the module graph primes (see jestPrime).
void ConfigurationGenerator;

describe("PermissionResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });
    afterAll(async () => {
        await test.afterAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
    });

    it("lists the registered permissions for a user who may read roles", async () => {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionService.createPermission({
            label: "Spec permission", type: "allow", schema: "Spec__zz__entity", actions: ["read", "update"],
        }));
        permissionService.register(permissionService.createPermission({
            label: "Spec field permission", type: "allow", schema: "Spec__zz__entity", fields: ["title"], actions: ["read"],
        }));
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__system__roles", ["read"]),
        ]));

        const result = await PermissionResolver.getInstance().getRegisteredPermissions(user);

        expect(result.length).toBe(result.data.length);
        const spec = result.data.filter((p) => p.schema === "Spec__zz__entity");
        expect(spec).toEqual([
            { label: "Spec permission", type: "allow", schema: "Spec__zz__entity", fields: [], actions: ["read", "update"] },
            { label: "Spec field permission", type: "allow", schema: "Spec__zz__entity", fields: ["title"], actions: ["read"] },
        ]);
        // Sorted by schema so the matrix can group by the `__` segments in one pass.
        const schemas = result.data.map((p) => p.schema);
        expect(schemas).toEqual([...schemas].sort((a, b) => a.localeCompare(b)));
    });

    it("denies the catalogue without read access on roles", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__system__users", ["read"]),
        ]));
        expect.assertions(1);
        try {
            await PermissionResolver.getInstance().getRegisteredPermissions(user);
        } catch (e) {
            expect(e).toBeInstanceOf(PermissionError);
        }
    });
});
