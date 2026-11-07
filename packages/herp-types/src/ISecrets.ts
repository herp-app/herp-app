/**
 * @file Types of the secret store: the state of its keyring and the status of one secret. A secret
 * value itself never has a type here, because no api hands it out except to its owner.
 */

/**
 * The keyring's state:
 * - `unconfigured`: `secrets.keyPath` is not set, so no secret can be written;
 * - `none`: configured, but no secret was written yet, so there is no keyring;
 * - `ready`: the keyring file holds the keys the database names;
 * - `key-missing`: the database names keys, but the file cannot be read;
 * - `key-mismatch`: the file holds other keys than the database names, or no keyring at all.
 */
export type SecretKeyringState = 'unconfigured' | 'none' | 'ready' | 'key-missing' | 'key-mismatch';

/**
 * The status of one secret, the only thing a read shows of it:
 * - `set`: a value is stored and its key is in the keyring;
 * - `empty`: no value is stored;
 * - `unreadable`: a value is stored, but its key is not in a readable keyring.
 */
export type SecretStatus = 'set' | 'empty' | 'unreadable';

/** What the System Manager shows of the secret store. */
export interface ISecretStoreStatus {
    state: SecretKeyringState;
    /** When the keyring was made; absent before the first secret. */
    keyringCreatedAt?: string;
    /** When an administrator confirmed that the recovery kit is kept safe; reset by a new key. */
    recoveryConfirmedAt?: string;
    recoveryConfirmedBy?: string;
    /** Whether the store has a recovery kit at all (a vault adapter would not). */
    recoveryKit: boolean;
}
