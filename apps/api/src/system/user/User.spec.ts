import { jest } from "@jest/globals";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import Resolver from "../resolver/Resolver.js";
import PermissionService from "../permissions/PermissionService.js";

/**
 * @file Specs of the user's roles: loaded once per instance, and the view an app acting as the
 * user works with (withActingApp), whose roles are marked copies while the user stays unmarked.
 */

const APP = "App.aa0000000000000000000001";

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

describe("User.withActingApp", () => {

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

    it("gives a separate view of the same user, marked with the app, and copies the roles already loaded", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const roles = await user.getRoles();
        const resolve = jest.spyOn(Resolver, "resolve");

        const view = user.withActingApp(APP);
        const viewRoles = await view.getRoles();

        expect(view).not.toBe(user);
        expect(view._hid.toString()).toBe(user._hid.toString());
        expect(view.actingApp).toBe(APP);
        expect(user.actingApp).toBeUndefined();
        expect(resolve).not.toHaveBeenCalled();
        expect(viewRoles).toHaveLength(roles.length);
        expect(viewRoles.every((role) => role.actingApp === APP)).toBe(true);
        expect(PermissionService.getInstance().isAdministrator(viewRoles)).toBe(false);

        expect(await user.getRoles()).toBe(roles);
        expect(roles.every((role) => role.actingApp === undefined)).toBe(true);
        expect(PermissionService.getInstance().isAdministrator(roles)).toBe(true);
    });

    it("loads and marks the roles itself when the user has not loaded them, leaving the user unloaded", async () => {
        const values = ContentGenerator.users.user();
        values.roles = [...values.roles, ...ContentGenerator.users.user([ContentGenerator.users.permission("Content", ["read"])]).roles];
        const user = test.createUser(values);
        const resolve = jest.spyOn(Resolver, "resolve");

        const viewRoles = await user.withActingApp(APP).getRoles();

        expect(resolve).toHaveBeenCalledTimes(2);
        expect(viewRoles).toHaveLength(2);
        expect(viewRoles.every((role) => role.actingApp === APP)).toBe(true);
        expect(PermissionService.getInstance().isAdministrator(viewRoles)).toBe(false);

        const roles = await user.getRoles();
        expect(resolve).toHaveBeenCalledTimes(4);
        expect(roles.every((role) => role.actingApp === undefined)).toBe(true);
        expect(PermissionService.getInstance().isAdministrator(roles)).toBe(true);
    });
});
