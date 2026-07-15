import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import NotificationResolver from "./NotificationResolver.js";
import NotificationService from "../system/notifications/NotificationService.js";
import UserService from "../system/user/UserService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import NotFoundError from "../system/systemLogMessages/NotFoundError.js";

void ConfigurationGenerator;

describe("NotificationResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    const userWith = (actions: string[]) =>
        test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Notification", actions)]));

    describe("list", () => {
        it("requires Notification read", async () => {
            const user = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Display", ["read"])]));
            await expect(NotificationResolver.getInstance().list({ user })).rejects.toBeInstanceOf(PermissionError);
        });

        it("scopes the list to the caller's roles (and not deleted)", async () => {
            const user = userWith(["read"]);
            const mock = jest.spyOn(NotificationService.getInstance(), "list").mockResolvedValue([] as any);

            await NotificationResolver.getInstance().list({ user });

            const filter = mock.mock.calls[0][0] as any;
            expect(filter.recipientRole).toEqual({ $in: user.roles.map((r) => String(r)) });
            expect(filter.deleted).toEqual({ $ne: true });
        });
    });

    describe("markRead / dismiss", () => {
        it("marks read when the caller is a recipient of the role", async () => {
            const user = userWith(["all"]);
            jest.spyOn(NotificationService.getInstance(), "getById")
                .mockResolvedValue({ _hid: "Content__system__notifications.1", recipientRole: String(user.roles[0]) } as any);
            const mark = jest.spyOn(NotificationService.getInstance(), "markRead").mockResolvedValue({} as any);

            await NotificationResolver.getInstance().markRead({ user, id: "Content__system__notifications.1" });
            expect(mark).toHaveBeenCalledWith("Content__system__notifications.1", true);
        });

        it("rejects when the caller is not a recipient", async () => {
            const user = userWith(["all"]);
            jest.spyOn(NotificationService.getInstance(), "getById")
                .mockResolvedValue({ _hid: "Content__system__notifications.1", recipientRole: "Content__system__roles.999" } as any);

            await expect(
                NotificationResolver.getInstance().dismiss({ user, id: "Content__system__notifications.1" }),
            ).rejects.toBeInstanceOf(PermissionError);
        });
    });

    describe("notifyUser", () => {
        /** A minimal recipient User whose personal role is titled `username`. */
        const fakeRecipient = (hid: string, username: string, roleTitle = username) => ({
            _hid: hid,
            values: { username },
            getRoles: async () => [{ title: roleTitle, _hid: { toString: () => `Role.${roleTitle}` } }],
        });

        it("delivers to the recipient's personal role (title === username)", async () => {
            const acting = userWith(["create"]);
            const recipient = fakeRecipient("Content__system__user.bob", "bob");
            jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(recipient as any);
            const create = jest.spyOn(NotificationService.getInstance(), "create").mockResolvedValue({} as any);

            await NotificationResolver.getInstance().notifyUser({
                user: acting,
                recipient: "Content__system__user.bob",
                message: "‘Positionsbild’ keeps one file",
                severity: "info",
            });

            const input = create.mock.calls[0][0] as any;
            expect(input.recipientRole).toBe("Role.bob");
            expect(input.message).toBe("‘Positionsbild’ keeps one file");
            expect(input.severity).toBe("info");
            expect(input.mentions).toEqual(["Content__system__user.bob"]);
            expect(input.author).toBe(acting._hid.toString());
        });

        it("notifies the caller (recipient omitted) without the create permission", async () => {
            const acting = userWith([]); // no Notification permission at all
            const username = String((acting.values as { username?: unknown }).username ?? "");
            // The caller's own personal role (title === their username). A user
            // holds their personal role, so its hid is one of `user.roles` —
            // which is exactly why self-delivery needs no `create` grant.
            const personalRoleHid = String(acting.roles[0]);
            jest.spyOn(acting, "getRoles").mockResolvedValue([
                { title: username, _hid: { toString: () => personalRoleHid } },
            ] as any);
            const create = jest.spyOn(NotificationService.getInstance(), "create").mockResolvedValue({} as any);

            await NotificationResolver.getInstance().notifyUser({ user: acting, message: "hi me" }); // no recipient ⇒ self

            expect(create).toHaveBeenCalled();
            expect((create.mock.calls[0][0] as any).recipientRole).toBe(personalRoleHid);
        });

        it("requires Notification:create to notify a different user", async () => {
            // A user with an unrelated permission — definitely no Notification:create.
            const acting = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Display", ["read"])]));
            jest.spyOn(UserService.getInstance(), "getUserById")
                .mockResolvedValue(fakeRecipient("Content__system__user.other", "other") as any);

            await expect(
                NotificationResolver.getInstance().notifyUser({ user: acting, recipient: "Content__system__user.other", message: "x" }),
            ).rejects.toBeInstanceOf(PermissionError);
        });

        it("throws NotFound when the user has no personal role", async () => {
            const acting = userWith(["create"]);
            // username is "alice" but the only role is titled "Team" — no match.
            jest.spyOn(UserService.getInstance(), "getUserById")
                .mockResolvedValue(fakeRecipient("Content__system__user.alice", "alice", "Team") as any);

            await expect(
                NotificationResolver.getInstance().notifyUser({ user: acting, recipient: "Content__system__user.alice", message: "x" }),
            ).rejects.toBeInstanceOf(NotFoundError);
        });
    });
});
