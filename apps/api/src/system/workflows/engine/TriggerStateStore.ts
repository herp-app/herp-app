import MongoAdapter from "../../../adapters/MongoAdapter.js";
import { generateNewId } from "../../utils/idProvider/IdProvider.js";

/** @file The refire guard store of the scheduled-query trigger: one state per trigger and record, written before the job. */

const COLLECTION = "workflow__triggerState";

/** Per-(trigger, record) refire state: when the scheduled query last fired
 *  for this record and which record revision it saw. */
export interface ITriggerStateRecord {
    _id: string;
    workflowHid: string;
    nodeId: string;
    contentHid: string;
    lastFiredAt: Date;
    /** The record's updatedAt at fire time — a later updatedAt re-arms the
     *  trigger ("fire once per record state"). */
    contentUpdatedAt?: Date;
}

/**
 * Owns the `workflow__triggerState` MongoDB collection (raw, like
 * `workflow__jobs`): the refire guard of the scheduled-query trigger. A
 * record fires once per record state — the guard is written
 * BEFORE the job is created (at-most-once), so a reminder can never go out
 * twice even if the process crashes in between.
 */
class TriggerStateStore {
    private static instance: TriggerStateStore;

    public static getInstance(): TriggerStateStore {
        if (!TriggerStateStore.instance) {
            TriggerStateStore.instance = new TriggerStateStore();
        }
        return TriggerStateStore.instance;
    }

    private constructor() {}

    private _collection() {
        return MongoAdapter.getInstance().getNativeDb().collection<ITriggerStateRecord>(COLLECTION);
    }

    public async init(): Promise<void> {
        await this._collection().createIndex(
            { workflowHid: 1, nodeId: 1, contentHid: 1 },
            { unique: true },
        );
    }

    /** Atomically claim the fire for a record state (called BEFORE the job
     *  create — at-most-once: a job lost to a crash between claim and create
     *  is accepted, a duplicate fire is not). Returns true when this caller
     *  won the claim; concurrent claimers (multi-instance ticks) serialize on
     *  the document / the unique index, so exactly one wins.
     *
     *  Refire semantics: fires when no state exists, when the record's
     *  updatedAt moved strictly forward, or when the record gained an
     *  updatedAt the stored state never saw (e.g. imported data edited for
     *  the first time). Both-missing stays fail-closed (fire exactly once
     *  ever). */
    public async tryMarkFired(args: {
        workflowHid: string;
        nodeId: string;
        contentHid: string;
        contentUpdatedAt?: Date;
    }): Promise<boolean> {
        const key = { workflowHid: args.workflowHid, nodeId: args.nodeId, contentHid: args.contentHid };
        try {
            if (!args.contentUpdatedAt) {
                // No record revision to compare — fire exactly once ever.
                await this._collection().insertOne({
                    _id: generateNewId("WorkflowTriggerState").toString(),
                    ...key,
                    lastFiredAt: new Date(),
                });
                return true;
            }
            const result = await this._collection().updateOne(
                {
                    ...key,
                    $or: [
                        { contentUpdatedAt: { $exists: false } },
                        { contentUpdatedAt: { $lt: args.contentUpdatedAt } },
                    ],
                },
                {
                    $set: { lastFiredAt: new Date(), contentUpdatedAt: args.contentUpdatedAt },
                    $setOnInsert: { _id: generateNewId("WorkflowTriggerState").toString() },
                },
                { upsert: true },
            );
            return result.modifiedCount > 0 || result.upsertedCount > 0;
        } catch (e) {
            // 11000: a doc exists that fails the updatedAt condition, or a
            // concurrent claim won the insert — lost the race, do not fire.
            if ((e as { code?: number })?.code === 11000) { return false; }
            throw e;
        }
    }

    /** Remove all guard rows of a deleted workflow (hids are never reused).
     *  Rows of removed trigger nodes or soft-deleted content are retained on
     *  purpose: deleting them would re-arm the guard and refire if the node
     *  id / content comes back. No TTL by design — expiry would break the
     *  at-most-once promise for unchanged records. */
    public async deleteForWorkflow(workflowHid: string): Promise<void> {
        await this._collection().deleteMany({ workflowHid });
    }

    /** Retention sweep: remove guard rows whose workflow no longer exists
     *  (deleteForWorkflow is best-effort on config delete and can be missed
     *  by a crash). Hids are never reused, so this can never re-arm a live
     *  guard. */
    public async purgeForMissingWorkflows(existingWorkflowHids: string[]): Promise<number> {
        const result = await this._collection().deleteMany({
            workflowHid: { $nin: existingWorkflowHids },
        });
        return result.deletedCount;
    }
}

export default TriggerStateStore;
