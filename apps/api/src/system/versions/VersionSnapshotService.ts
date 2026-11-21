import Schema from "../schemas/Schema.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import FilterService from "../filters/FilterService.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { VersionAction } from "./buildVersionValues.js";

/**
 * @file The full-snapshot store of record versions, on the versions database: writes a snapshot per
 * versioned save and reads them back for reconstruction.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Collection name for full snapshots; lives on the versions store. */
const SNAPSHOT_COLLECTION = "system__versionSnapshots";

/**
 * Values of a single full-snapshot record. `snapshot` is the complete
 * content state (JSON-encoded) at the time of the change — enough to
 * reconstruct the document at that point without replaying diffs.
 */
export interface IVersionSnapshotValues extends IValues {
    parent: string;
    /** Hid of the light-history Version record this snapshot belongs to. */
    version?: string;
    action: VersionAction;
    snapshot: string;
    createdBy?: string;
    createdAt: Date;
    tenant?: string;
}

/**
 * Versions module — full snapshots.
 *
 * A purpose-built collection (not a content entity) persisted on the
 * MongoAdapter "versions" store, so it can be hosted on a separate/slower
 * database. One record per content change, unless the entity opts out via
 * `disableVersionSnapshot: true`. Stores the complete post-change values for
 * point-in-time reconstruction; RFC-6902 patches between snapshots come from
 * snapshotPatch.ts.
 */
class VersionSnapshotService {
    private static instance: VersionSnapshotService;

    private readonly _schema = new Schema("VersionSnapshot").load({
        parent: { type: "field", name: "parent", bundle: SYSTEM_BUNDLE, fieldType: "string", label: "Parent" },
        version: { type: "field", name: "version", bundle: SYSTEM_BUNDLE, fieldType: "string", label: "Version", optional: true },
        action: { type: "field", name: "action", bundle: SYSTEM_BUNDLE, fieldType: "string", label: "Action" },
        snapshot: { type: "field", name: "snapshot", bundle: SYSTEM_BUNDLE, fieldType: "string", label: "Snapshot" },
        createdBy: { type: "field", name: "createdBy", bundle: SYSTEM_BUNDLE, fieldType: "string", label: "Created By", optional: true },
        createdAt: { type: "field", name: "createdAt", bundle: SYSTEM_BUNDLE, fieldType: "date", label: "Created At" },
        tenant: { type: "field", name: "tenant", bundle: SYSTEM_BUNDLE, fieldType: "string", label: "Tenant", optional: true },
    });

    public static getInstance(): VersionSnapshotService {
        if (!VersionSnapshotService.instance) {
            VersionSnapshotService.instance = new VersionSnapshotService();
        }
        return VersionSnapshotService.instance;
    }

    /** Register the snapshot collection on the versions store. */
    public async init(): Promise<void> {
        // No full-text index: nobody searches snapshots, and it would index every string of the
        // whole serialized record on every save.
        await MongoAdapter.getInstance().createSchema(SNAPSHOT_COLLECTION, this._schema, "versions", { textIndex: false });
    }

    /** Persist one full snapshot to the versions store. */
    public async write(values: IVersionSnapshotValues): Promise<void> {
        const doc = this._schema.build(values);
        await MongoAdapter.getInstance().createDocument(SNAPSHOT_COLLECTION, doc, "versions");
    }

    /** Delete the snapshots belonging to the given version records. */
    public async deleteForVersions(versionHids: string[]): Promise<void> {
        if (versionHids.length === 0) { return; }
        const filter = FilterService.getInstance().getFilterSchema(this._schema).build({ _hid: "", fields: { version: { $in: versionHids } } });
        await MongoAdapter.getInstance().deleteDocumentHard(SNAPSHOT_COLLECTION, filter, "versions");
    }

    /** All snapshots for a content document, newest first. */
    public async getForParent(parentHid: string): Promise<IValues[]> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema).build({ _hid: "", fields: { parent: { $eq: parentHid } } });
        return MongoAdapter.getInstance().findDocuments(SNAPSHOT_COLLECTION, this._schema, {
            store: "versions",
            sort: { createdAt: -1 },
            filter,
        });
    }
}

export default VersionSnapshotService;
export { SNAPSHOT_COLLECTION };
