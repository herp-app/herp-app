import { jest } from "@jest/globals";
import TestSetup from "../../../test/TestSetup.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import EventLogService from "../eventLogs/EventLogService.js";
import { emitContentEvent } from "../eventLogs/emitContentEvent.js";
import VersionService from "./VersionService.js";
import VersionSnapshotService from "./VersionSnapshotService.js";
import { eventToContentChange } from "./eventToContentChange.js";
import { mergeFieldChanges } from "./mergeFieldChanges.js";
import type EventLog from "../eventLogs/EventLog.js";
import type { IVersion } from "./VersionService.js";
import type ContentSchema from "../content/ContentSchema.js";
import type Content from "../content/Content.js";
import type { IContentEvent } from "../eventLogs/emitContentEvent.js";
import type { IFieldChange } from "herp-types";

/**
 * A credential change reaches the history as `{ path, redacted: true }`: the content bus names the
 * changed credential, the Versions module records it without a value, and squashing keeps it.
 * Versions are kept in memory, as in VersionService.spec's squashing harness.
 */

const USER = "Content__system__users.6a0c33d84e5a9e3f1c2b7d10";
const ACTOR = "Content__system__users.6a0c33d84e5a9e3f1c2b7d14";
const OLD_HASH = "$2b$10$oldoldoldoldoldoldoldoldoldoldoldoldoldoldoldoldold";
const NEW_HASH = "$2b$10$newnewnewnewnewnewnewnewnewnewnewnewnewnewnewnewnew";

describe("redacted credential changes in the history", () => {
    const test = new TestSetup();
    let stored: IVersion[];

    /** Emit a users update on the bus and record it the way VersionService._onEvent does. */
    async function updateUser(before: IContentEvent["after"], after: IContentEvent["after"]): Promise<void> {
        const events: EventLog[] = [];
        const listener = (event: EventLog) => {
            events.push(event);
        };
        EventLogService.getInstance().on(["content", "system", "users"], listener);
        try {
            emitContentEvent({ action: "update", bundle: "system", entity: "users", hid: USER, before, after, actor: ACTOR });
        } finally {
            EventLogService.getInstance().off(listener);
        }
        expect(events).toHaveLength(1);
        const input = eventToContentChange(events[0]);
        expect(input).not.toBeNull();
        if (input) {
            await VersionService.getInstance().record(input);
        }
    }

    function changesOf(version: IVersion): unknown[] {
        return JSON.parse(version.changes) as unknown[];
    }

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        stored = [];
        let counter = 0;
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue({ build: (values: Record<string, unknown>) => ({ ...values }) } as unknown as ContentSchema);
        jest.spyOn(ContentService.getInstance(), "create").mockImplementation(async (content) => {
            const version = { ...(content as unknown as IVersion), _hid: `Content__system__versions.v${++counter}` } as IVersion;
            stored.unshift(version);
            return version as unknown as Content;
        });
        jest.spyOn(VersionService.getInstance(), "list").mockImplementation(async () => [...stored]);
        jest.spyOn(MongoAdapter.getInstance(), "deleteDocumentHardById").mockImplementation(async (_collection, id) => {
            stored = stored.filter((version) => !String(version._hid).endsWith(`.${id}`));
        });
        jest.spyOn(VersionSnapshotService.getInstance(), "deleteForVersions").mockResolvedValue(undefined);
        jest.spyOn(VersionSnapshotService.getInstance(), "write").mockResolvedValue(undefined);
        jest.spyOn(EntityService.getInstance(), "getEntityByName").mockReturnValue(undefined);
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("records a password-only update as a redacted entry", async () => {
        await updateUser({ _hid: USER, username: "ada", password: OLD_HASH }, { _hid: USER, username: "ada", password: NEW_HASH });

        expect(stored).toHaveLength(1);
        expect(stored[0].action).toBe("update");
        expect(changesOf(stored[0])).toEqual([{ path: "password", redacted: true }]);
        expect(JSON.stringify(stored)).not.toContain("$2b$");
    });

    it("keeps the redacted entry when a later save by the same user squashes it", async () => {
        await updateUser({ _hid: USER, realName: "Ada", password: OLD_HASH }, { _hid: USER, realName: "Ada", password: NEW_HASH });
        await updateUser({ _hid: USER, realName: "Ada", password: NEW_HASH }, { _hid: USER, realName: "Ada L.", password: NEW_HASH });

        expect(stored).toHaveLength(1);
        expect(changesOf(stored[0])).toEqual([
            { path: "password", redacted: true },
            { path: "realName", before: "Ada", after: "Ada L." },
        ]);
    });

    it("merges redacted entries without netting them out", () => {
        const redacted: IFieldChange = { path: "password", redacted: true };
        expect(mergeFieldChanges([redacted], [])).toEqual([redacted]);
        expect(mergeFieldChanges([{ path: "password", before: "a", after: "b" }], [redacted])).toEqual([redacted]);
        expect(mergeFieldChanges([redacted], [{ path: "password", before: "a", after: "b" }])).toEqual([redacted]);
        expect(mergeFieldChanges([{ path: "name", before: "a", after: "b" }], [{ path: "name", before: "b", after: "a" }])).toEqual([]);
    });
});
