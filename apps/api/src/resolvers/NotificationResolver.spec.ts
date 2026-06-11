import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import NotificationResolver from "./NotificationResolver.js";
import NotificationService from "../system/notifications/NotificationService.js";
import PermissionError from "../system/permissions/PermissionError.js";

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
});
