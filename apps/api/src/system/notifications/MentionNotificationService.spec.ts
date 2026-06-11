import { jest } from "@jest/globals";
import MentionNotificationService from "./MentionNotificationService.js";
import NotificationService from "./NotificationService.js";
import ContentService from "../content/ContentService.js";
import UserService from "../user/UserService.js";

describe("MentionNotificationService", () => {

    // user hid -> its role hids; role hid -> role record (type "user" = personal).
    const userRoles: Record<string, string[]> = {
        "User.actor": ["Role.pActor"],
        "User.7": ["Role.p7"],
        "User.8": ["Role.p8"],
    };
    const roles: Record<string, { _hid: string; type: string }> = {
        "Role.pActor": { _hid: "Role.pActor", type: "user" },
        "Role.p7": { _hid: "Role.p7", type: "user" },
        "Role.p8": { _hid: "Role.p8", type: "user" },
    };

    let createMock: jest.SpiedFunction<typeof NotificationService.prototype.create>;

    beforeEach(() => {
        jest.spyOn(ContentService.getInstance(), "getByNameAndId")
            .mockImplementation(async ({ id }: any) => ({ values: { _hid: id, roles: userRoles[id] ?? [] } }) as any);
        jest.spyOn(UserService.getInstance(), "getRoleById")
            .mockImplementation(async (id: string) => ({ values: roles[id] }) as any);
        jest.spyOn(ContentService.getInstance(), "get")
            .mockResolvedValue({ data: [{ values: { _hid: "User.7" } }, { values: { _hid: "User.8" } }], length: 2 } as any);
        createMock = jest.spyOn(NotificationService.getInstance(), "create").mockResolvedValue({} as any);
    });

    afterEach(() => jest.restoreAllMocks());

    it("notifies the mentioned user's personal role", async () => {
        await MentionNotificationService.getInstance().process({
            values: { body: "hey {{mention(User.7;bob)}}" } as any,
            actor: "User.actor",
            message: "hey",
        });
        expect(createMock).toHaveBeenCalledTimes(1);
        const arg = createMock.mock.calls[0][0];
        expect(arg.recipientRole).toBe("Role.p7");
        expect(arg.type).toBe("mention");
        expect(arg.mentions).toEqual(["User.7"]);
    });

    it("never notifies the actor about their own mention", async () => {
        await MentionNotificationService.getInstance().process({
            values: { body: "note to self {{mention(User.actor;me)}}" } as any,
            actor: "User.actor",
            message: "x",
        });
        expect(createMock).not.toHaveBeenCalled();
    });

    it("does not re-notify mentions already present in the previous value", async () => {
        await MentionNotificationService.getInstance().process({
            values: { body: "still {{mention(User.7;bob)}}" } as any,
            previousValues: { body: "before {{mention(User.7;bob)}}" } as any,
            actor: "User.actor",
            message: "x",
        });
        expect(createMock).not.toHaveBeenCalled();
    });

    it("@all fans out to every user's personal role (minus the actor)", async () => {
        await MentionNotificationService.getInstance().process({
            values: { body: "{{mention(all;all)}}" } as any,
            actor: "User.actor",
            message: "broadcast",
        });
        const targets = createMock.mock.calls.map((c) => c[0].recipientRole).sort();
        expect(targets).toEqual(["Role.p7", "Role.p8"]);
    });
});
