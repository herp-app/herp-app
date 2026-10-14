import { jest } from "@jest/globals";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import Resolver from "../resolver/Resolver.js";

describe("User.getRoles", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("loads the roles once for calls that arrive while the load runs, and never appends them again", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const resolve = jest.spyOn(Resolver, "resolve");

        const [first, second, third] = await Promise.all([user.getRoles(), user.getRoles(), user.getRoles()]);
        const later = await user.getRoles();

        expect(first).toHaveLength(1);
        expect(second).toBe(first);
        expect(third).toBe(first);
        expect(later).toBe(first);
        expect(later).toHaveLength(1);
        expect(resolve).toHaveBeenCalledTimes(1);
    });

    it("does not keep a failed load: the next call loads again", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const original = Resolver.resolve.bind(Resolver);
        jest.spyOn(Resolver, "resolve")
            .mockRejectedValueOnce(new Error("database unavailable"))
            .mockImplementation(original);

        await expect(user.getRoles()).rejects.toThrow("database unavailable");
        const roles = await user.getRoles();

        expect(roles).toHaveLength(1);
    });
});
