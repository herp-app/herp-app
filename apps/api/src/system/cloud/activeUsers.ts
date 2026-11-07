import Mongoose from 'mongoose';

/** @file Counts the billable users of the installation for the herp Cloud entitlement refresh. */

type Db = Mongoose.mongo.Db;

/** A cap far above any installation, so a broken count never reports an absurd number. */
const MAX_REPORTED_USERS = 1_000_000;

/**
 * The billable users the entitlement refresh reports: every user of the
 * installation that is not deleted and not an app user (`userType` without `app`), each once. A
 * user without `userType` predates the field and counts as a person.
 *
 * Counted natively on the stored collection, in the database `_herp_cloud` lives in: the content API
 * would count only what one viewer may see, and a soft-deleted user must not be billed.
 */
export async function countActiveUsers(db: Db = Mongoose.connection.db): Promise<number> {
    if (!db) {
        throw new Error('The database is not connected.');
    }
    const count = await db.collection('system__users').countDocuments({ deleted: { $ne: true }, userType: { $ne: 'app' } });
    return Math.min(count, MAX_REPORTED_USERS);
}
