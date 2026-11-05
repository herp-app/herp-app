import type { SecretKeyringState, SecretStatus } from 'herp-types';
import AdministrationError from '../systemLogMessages/AdministrationError.js';

/**
 * @file The port of the secret store: what the core needs from any place that keeps secrets. The
 * local adapter keeps them encrypted in Mongo with a keyring file; a vault could be another one.
 * Values go in and out as plain text here, so only `SecretService` talks to a store.
 */

/**
 * Where a secret lives: the hid of the record (or settings document) that owns it and the path of
 * its field. List items are named by their fixed `Item.<hex>` hid, never by their index.
 */
export interface ISecretAddress {
    owner: string;
    path: ReadonlyArray<string>;
}

/** Why a secret operation is refused. The message never holds a value. */
export class SecretStoreError extends AdministrationError {
    readonly reason: SecretKeyringState | 'unreadable' | 'invalid-address';

    constructor(reason: SecretKeyringState | 'unreadable' | 'invalid-address', message: string) {
        super({ message });
        this.name = 'SecretStoreError';
        this.reason = reason;
    }
}

/** The statuses of the secrets of some owners: owner hid → joined path → status. Absent is `empty`. */
export type SecretStatuses = Map<string, Map<string, Exclude<SecretStatus, 'empty'>>>;

export interface ISecretStore {
    /** The state of the store's keys. */
    state(): Promise<SecretKeyringState>;
    /** Stores a value, replacing the one before. */
    set(address: ISecretAddress, value: string, actor: string): Promise<void>;
    /** Removes a value; nothing happens when there is none. */
    clear(address: ISecretAddress): Promise<void>;
    /** Removes every value of an owner, e.g. when its record is deleted. Answers how many. */
    clearOwner(owner: string): Promise<number>;
    /** The plain value, or undefined when none is stored. `revealedTo` is noted on the row when given. */
    reveal(address: ISecretAddress, revealedTo?: string): Promise<string | undefined>;
    /** The status of every stored secret of the given owners, one query for all. */
    statuses(owners: ReadonlyArray<string>): Promise<SecretStatuses>;
    /** When the keys were made and whether the recovery kit was confirmed. Stores without a kit omit it. */
    recoveryInfo?(): Promise<ISecretRecoveryInfo>;
    /** The recovery kit: what restores the keys when put back in place. Only while the state is `ready`. */
    recoveryKit?(): Promise<string>;
    /** Notes that an administrator keeps the recovery kit safe. */
    confirmRecovery?(actor: string): Promise<void>;
}

export interface ISecretRecoveryInfo {
    keyringCreatedAt?: Date;
    recoveryConfirmedAt?: Date;
    recoveryConfirmedBy?: string;
}

/** The path as the stores keep it. `/` cannot occur in a field name or an item hid. */
export function joinSecretPath(path: ReadonlyArray<string>): string {
    return path.join('/');
}

const OWNER_PATTERN = /^[A-Za-z][A-Za-z0-9_]*\.[0-9a-f]{24}$/;
const SEGMENT_PATTERN = /^[A-Za-z0-9_$-]+(\.[0-9a-f]{24})?$/;

/** Throws unless the address names an owner hid and a path of plain segments. */
export function assertSecretAddress(address: ISecretAddress): void {
    const { owner, path } = address;
    if (typeof owner !== 'string' || !OWNER_PATTERN.test(owner)) {
        throw new SecretStoreError('invalid-address', `The secret owner ${JSON.stringify(owner)} is no hid.`);
    }
    if (!Array.isArray(path) || path.length === 0 || path.length > 16 || !path.every((segment) => typeof segment === 'string' && SEGMENT_PATTERN.test(segment))) {
        throw new SecretStoreError('invalid-address', `The secret path ${JSON.stringify(path)} of ${owner} is not valid.`);
    }
}
