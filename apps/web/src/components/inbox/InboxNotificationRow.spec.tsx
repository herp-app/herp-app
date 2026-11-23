import type { INotificationInstance, INotificationRecord } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createStore } from "jotai";

/**
 * @file Specs of the icon of an inbox update: its own icon, @ for a mention (a record of type
 * `mention`), else the icon of its severity. Every persisted notification has an author (the user
 * who created the record), so the author does not make a mention. The icon sits in a circle tinted
 * by the severity, also beside an own icon or a mention; success, warning and error are named for
 * screen readers.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock("../notifications/useNotificationContent", () => ({
    default: () => ({
        unread: true, titleReplace: {}, excerpt: "Excerpt", dateLabel: "now", hasSource: false,
        close: () => undefined, deleteSelf: () => undefined, markReadNow: () => undefined, openSource: () => undefined,
    }),
}));

const { default: InboxNotificationRow } = await import("./InboxNotificationRow");
const { notificationsAtom, setServerNotificationsAtom } = await import("../notifications/NotificationContext");

const AUTHOR = "Content__system__users.6526b7e0f1c2a3b4c5d6e770";

function notification(overrides: Partial<INotificationInstance>): INotificationInstance {
    return {
        id: 1, message: "Something happened", title: "Update", closed: false, hidden: true,
        date: new Date("2026-11-19T10:00:00.000Z"), modified: new Date("2026-11-19T10:00:00.000Z"),
        serverId: "Content__system__notifications.6526b7e0f1c2a3b4c5d6e771", author: AUTHOR,
        ...overrides,
    };
}

/** The glyph name of the row's icon. */
function iconOf(instance: INotificationInstance): string {
    const { container } = render(<InboxNotificationRow notification={instance} onNavigate={() => undefined} />);
    const icon = container.querySelector("[translate='no']");
    const name = icon?.textContent ?? "";
    cleanup();
    return name;
}

afterEach(() => cleanup());

describe("<InboxNotificationRow> icon", () => {
    it("shows the severity of a notification that has an author but is no mention", () => {
        expect(iconOf(notification({ severity: "error" }))).toBe("error_outline");
        expect(iconOf(notification({ severity: "warning" }))).toBe("warning_amber");
        expect(iconOf(notification({}))).toBe("info_outline");
    });

    it("shows @ for a mention and the notification's own icon before anything else", () => {
        expect(iconOf(notification({ type: "mention", severity: "info" }))).toBe("alternate_email");
        expect(iconOf(notification({ type: "mention", icon: "task_alt" }))).toBe("task_alt");
    });
});

/** The severity circle around the row's icon and the icon's accessible name. */
function severityOf(instance: INotificationInstance): { severity: string | null; name: string | null } {
    const { container } = render(<InboxNotificationRow notification={instance} onNavigate={() => undefined} />);
    const icon = container.querySelector("[translate='no']");
    const result = {
        severity: icon?.parentElement?.getAttribute("data-severity") ?? null,
        name: icon?.getAttribute("aria-label") ?? null,
    };
    cleanup();
    return result;
}

describe("<InboxNotificationRow> severity", () => {
    it("tints the icon's circle by severity, info when none is set", () => {
        expect(severityOf(notification({ severity: "error" })).severity).toBe("error");
        expect(severityOf(notification({ severity: "warning" })).severity).toBe("warning");
        expect(severityOf(notification({ severity: "success" })).severity).toBe("success");
        expect(severityOf(notification({})).severity).toBe("info");
    });

    it("keeps the severity beside an own icon and a mention", () => {
        expect(severityOf(notification({ icon: "task_alt", severity: "error" })).severity).toBe("error");
        expect(severityOf(notification({ type: "mention", severity: "warning" })).severity).toBe("warning");
    });

    it("names success, warning and error for screen readers, info stays unnamed", () => {
        expect(severityOf(notification({ severity: "error" })).name).toBe("Error");
        expect(severityOf(notification({ severity: "warning" })).name).toBe("Warning");
        expect(severityOf(notification({ severity: "success" })).name).toBe("Success");
        expect(severityOf(notification({ severity: "info" })).name).toBeNull();
    });
});

describe("setServerNotificationsAtom", () => {
    it("keeps the record's type on the instance", () => {
        const store = createStore();
        const record = {
            _hid: "Content__system__notifications.6526b7e0f1c2a3b4c5d6e772", recipientRole: "Role.6526b7e0f1c2a3b4c5d6e773",
            type: "mention", message: "You were mentioned", severity: "info", createdBy: AUTHOR,
        } as unknown as INotificationRecord;
        store.set(setServerNotificationsAtom, { records: [record], live: false });
        expect(store.get(notificationsAtom)[0]?.type).toBe("mention");
    });
});
