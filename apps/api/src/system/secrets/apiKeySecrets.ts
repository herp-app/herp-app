import MongoAdapter from '../../adapters/MongoAdapter.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import SecretService from './SecretService.js';

/**
 * @file The secrets of api keys in the secret store (notes/SECRETS_PLAN.md, decision G). The
 * signature check needs the raw secret, so it cannot be hashed; in the store it is encrypted, and a
 * database dump alone no longer opens every key. While the store has no usable keyring (no
 * `secrets.keyPath`), a secret stays in its record as before. The check reads the store first, then
 * the record, and the boot moves every secret still in a record into the store.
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

/**
 * Moves the secret of a freshly written api key from its record into the store, when the store can
 * take it. The record keeps its secret otherwise, and the boot moves it later. A failure is logged,
 * never thrown: the key works either way.
 */
export async function sealApiKeySecret(keyHid: string, secret: unknown): Promise<boolean> {
    if (typeof secret !== 'string' || !secret || !(await storeWritable())) {
        return false;
    }
    try {
        await SecretService.getInstance().set({ owner: keyHid, path: SECRET_PATH }, secret, 'system');
        await MongoAdapter.getInstance().getNativeDb().collection(API_KEY_COLLECTION).updateOne({ _hid: keyHid }, { $unset: { secret: '' } });
        return true;
    } catch (error) {
        SystemLogMessageService.getInstance().log({
            message: `The secret of api key ${keyHid} stays in its record: the secret store did not take it (${(error as Error).message}).`,
            variant: 'warning',
            source: 'server',
            category: 'secret',
            readableOnUi: false,
        });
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
