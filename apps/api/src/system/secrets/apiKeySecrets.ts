import type { SecretStatus } from 'herp-types';
import MongoAdapter from '../../adapters/MongoAdapter.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import SecretService from './SecretService.js';
import { joinSecretPath } from './ISecretStore.js';

/**
 * @file The secrets of api keys in the secret store (notes/SECRETS_PLAN.md, decision G). The
 * signature check needs the raw secret, so it cannot be hashed; in the store it is encrypted, and a
 * database dump alone no longer opens every key. While the store has no usable keyring (no
 * `secrets.keyPath`), a secret stays in its record as before. The check reads the store first, then
 * the record, and the boot moves every secret still in a record into the store. A secret that is
 * already in the store is never overwritten from a record. When the store cannot read it, the
 * record keeps its secret too, so the key keeps working.
 */

/** The collection of the api keys (`Content__system__userApiKeys`). */
const API_KEY_COLLECTION = 'system__userApiKeys';
/** Where an api key's secret lives in the store: owner is the key's hid. */
const SECRET_PATH = ['secret'];

/** Whether the store can take a secret now: a keyring that is ready, or one the first secret makes. */
async function storeWritable(): Promise<boolean> {
    const state = await SecretService.getInstance().state();
    return state === 'ready' || state === 'none';
}

/** Removes the secret from the key's record. */
async function removeRecordSecret(keyHid: string): Promise<void> {
    await MongoAdapter.getInstance().getNativeDb().collection(API_KEY_COLLECTION).updateOne({ _hid: keyHid }, { $unset: { secret: '' } });
}

/**
 * The status of the key's secret in the store, without reading the value: `set` when the store can
 * read it, `unreadable` when its keyring key is missing, undefined when the store has no row.
 */
async function storedSecretStatus(keyHid: string): Promise<Exclude<SecretStatus, 'empty'> | undefined> {
    const statuses = await SecretService.getInstance().statuses([keyHid]);
    return statuses.get(keyHid)?.get(joinSecretPath(SECRET_PATH));
}

/** Logs a warning about the key. The message never holds a secret. */
function warn(message: string): void {
    SystemLogMessageService.getInstance().log({
        message,
        variant: 'warning',
        source: 'server',
        category: 'secret',
        readableOnUi: false,
    });
}

/**
 * Moves the secret of a freshly written api key from its record into the store, when the store can
 * take it. The record keeps its secret otherwise, and the boot moves it later. A failure is logged,
 * never thrown: the key works either way.
 *
 * A secret that is already in the store is never overwritten. Before, the record's value replaced
 * it, and the key then refused everyone who holds the real one. When the store can read its secret,
 * the check uses that one, so the value in the record is stale. It is removed from the record, and a
 * warning is logged. When the store cannot read its secret (its keyring key is lost), the check uses
 * the record's value. Then both stay as they are, so the key keeps working, and a warning is logged.
 */
export async function sealApiKeySecret(keyHid: string, secret: unknown): Promise<boolean> {
    if (typeof secret !== 'string' || !secret || !(await storeWritable())) {
        return false;
    }
    try {
        const stored = await storedSecretStatus(keyHid);
        if (stored === 'set') {
            await removeRecordSecret(keyHid);
            warn(`Api key ${keyHid} already has a secret in the secret store, and its record held one too. The value in the record was removed and not stored. The key keeps the secret from the store.`);
            return false;
        }
        if (stored === 'unreadable') {
            warn(`Api key ${keyHid} has a secret in the secret store that cannot be read now, and its record holds one too. Both stay as they are. The key signs with the secret from its record until the keyring is back.`);
            return false;
        }
        await SecretService.getInstance().set({ owner: keyHid, path: SECRET_PATH }, secret, 'system');
        await removeRecordSecret(keyHid);
        return true;
    } catch (error) {
        warn(`The secret of api key ${keyHid} stays in its record: the secret store did not take it (${(error as Error).message}).`);
        return false;
    }
}

/**
 * The raw secret of an api key for the signature check: from the store, else from the record (a
 * key written while the store had no keyring). Undefined when neither holds one, so the check fails.
 */
export async function apiKeySecretOf(record: { _hid?: unknown, secret?: unknown }): Promise<string | undefined> {
    const keyHid = record._hid === undefined || record._hid === null ? '' : String(record._hid);
    if (keyHid) {
        try {
            const stored = await SecretService.getInstance().reveal({ owner: keyHid, path: SECRET_PATH });
            if (stored !== undefined) {
                return stored;
            }
        } catch {
            // Unreadable in the store (lost keyring): the record is all that is left.
        }
    }
    return typeof record.secret === 'string' && record.secret ? record.secret : undefined;
}

/**
 * Moves every api key secret still in a record into the store. Idempotent, so it runs at every
 * boot of the serving core and also picks up keys written while no keyring was configured.
 * A key that already has a secret in the store keeps it (see sealApiKeySecret).
 * Answers how many were moved.
 */
export async function reconcileApiKeySecrets(): Promise<number> {
    if (!(await storeWritable())) {
        return 0;
    }
    const records = await MongoAdapter.getInstance().getNativeDb().collection(API_KEY_COLLECTION)
        .find({ secret: { $exists: true } }, { projection: { _hid: 1, secret: 1 } })
        .toArray();
    let moved = 0;
    for (const record of records) {
        if (await sealApiKeySecret(String(record._hid), record.secret)) {
            moved++;
        }
    }
    if (moved > 0) {
        SystemLogMessageService.getInstance().log({
            message: `${moved} api key secret(s) were moved from the database records into the secret store.`,
            variant: 'info',
            source: 'server',
            category: 'secret',
            readableOnUi: false,
        });
    }
    return moved;
}
