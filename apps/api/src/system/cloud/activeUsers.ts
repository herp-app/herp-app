import Mongoose from 'mongoose';

/** @file Counts the billable users of the installation for the herp Cloud entitlement refresh. */

type Db = Mongoose.mongo.Db;

/** User types that are no billable person. */
const NOT_BILLABLE_USER_TYPES = ['app', 'technical'];

/** A cap far above any installation, so a broken count never reports an absurd number. */
const MAX_REPORTED_USERS = 1_000_000;

/**
 * The billable users the entitlement refresh reports: every user of the
 * installation that is not deleted, not an app user and not a technical user (`userType` with
 * neither `app` nor `technical`), each once. A technical user holds the api key of a shop or another
 * server; it acts with its own rights but is no person. A user without `userType` predates the
 * field and counts as a person.
 *
 * Counted natively on the stored collection, in the database `_herp_cloud` lives in: the content API
 * would count only what one viewer may see, and a soft-deleted user must not be billed.
 */
export async function countActiveUsers(db: Db = Mongoose.connection.db): Promise<number> {
    if (!db) {
        throw new Error('The database is not connected.');
    }
    const count = await db.collection('system__users').countDocuments({ deleted: { $ne: true }, userType: { $nin: NOT_BILLABLE_USER_TYPES } });
    return Math.min(count, MAX_REPORTED_USERS);
}
