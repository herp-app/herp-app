import EventLogService from "../eventLogs/EventLogService.js";
import ContentService from "../content/ContentService.js";
import { consoleError } from "../utils/helper.js";
import { buildVersionValues } from "./buildVersionValues.js";
import type { IContentChangeInput } from "./buildVersionValues.js";
import { eventToContentChange } from "./eventToContentChange.js";
import type EventLog from "../eventLogs/EventLog.js";

const VERSION_BUNDLE = "system";
const VERSION_ENTITY = "versions";

/**
 * Versions module — light history.
 *
 * Subscribes to the EventLog content-change stream (`content:create|update|
 * delete`, whose `payload.data` carries the generic before/after/actor meta)
 * and writes one `system__versions` record per change. The field-level diff
 * is computed from before/after for updates.
 *
 * Writes go through ContentService.create (no EventLog emit), so versioning
 * the versions collection cannot recurse. As a defensive guard we also skip
 * changes to the versions entity itself.
 */
class VersionService {
    private static instance: VersionService;

    /** Stable bound handler so re-subscribing replaces rather than stacks. */
    private readonly _handler = (event: EventLog) => this._onEvent(event);

    public static getInstance(): VersionService {
        if (!VersionService.instance) {
            VersionService.instance = new VersionService();
        }
        return VersionService.instance;
    }

    /**
     * Start listening for content changes. Requires the `system__versions`
     * collection to be registered (ContentService.init) beforehand.
     */
    public init() {
        EventLogService.getInstance().on(["content"], ["create", "update", "delete"], this._handler);
    }

    private _onEvent(event: EventLog) {
        try {
            const input = eventToContentChange(event);
            if (!input) return;
            // Never version the version store itself.
            if (this._isVersionContent(input.parentHid)) return;
            void this.record(input).catch((e) => consoleError("VersionService.record failed", e));
        } catch (e) {
            consoleError("VersionService._onEvent failed", e);
        }
    }

    private _isVersionContent(hid: string): boolean {
        // Version hids are minted under the versions content collection; the
        // hid type prefix encodes the entity, so a string check suffices.
        return hid.startsWith("Content__system__versions.");
    }

    /**
     * Persist a single light-history version record for a content change.
     * Public so the write path can be exercised directly in tests.
     */
    public async record(input: IContentChangeInput): Promise<void> {
        const values = buildVersionValues(input, new Date());
        const schema = ContentService.getInstance().getContentSchemaByName(VERSION_BUNDLE, VERSION_ENTITY);
        const content = schema.build(values);
        await ContentService.getInstance().create(content);
    }
}

export default VersionService;
