import { jest } from '@jest/globals';
import type { SecretKeyringState, SecretStatus } from 'herp-types';
import type { ISecretAddress, ISecretStore, SecretStatuses } from '../src/system/secrets/ISecretStore.js';
import { SecretStoreError } from '../src/system/secrets/ISecretStore.js';
import SecretService from '../src/system/secrets/SecretService.js';

/**
 * @file A secret store in memory for specs that do not run a database. It answers statuses like the
 * local store answers them for its rows, can mark a secret as unreadable, and `useMemorySecrets`
 * puts it behind `SecretService.getInstance()` with a log the spec can read.
 */

export class MemorySecretStore implements ISecretStore {
    values = new Map<string, string>();
    /** Keys (`owner|path`) whose value cannot be read, like one whose key is not in the keyring. */
    unreadable = new Set<string>();
    keyringState: SecretKeyringState = 'ready';

    private _key = (address: ISecretAddress) => `${address.owner}|${address.path.join('/')}`;

    async state() { return this.keyringState; }
    async set(address: ISecretAddress, value: string) { this.values.set(this._key(address), value); }
    async clear(address: ISecretAddress) { this.values.delete(this._key(address)); }
    async clearOwner(owner: string) {
        const keys = [...this.values.keys()].filter((key) => key.startsWith(`${owner}|`));
        keys.forEach((key) => this.values.delete(key));
        return keys.length;
    }
    async reveal(address: ISecretAddress) {
        if (this.unreadable.has(this._key(address))) {
            throw new SecretStoreError('unreadable', 'The secret cannot be read.');
        }
        return this.values.get(this._key(address));
    }
    async statuses(owners: ReadonlyArray<string>): Promise<SecretStatuses> {
        const statuses: SecretStatuses = new Map();
        for (const key of this.values.keys()) {
            const [owner, path] = key.split('|');
            if (owners.includes(owner)) {
                const forOwner = statuses.get(owner) ?? new Map<string, Exclude<SecretStatus, 'empty'>>();
                forOwner.set(path, this.unreadable.has(key) ? 'unreadable' : 'set');
                statuses.set(owner, forOwner);
            }
        }
        return statuses;
    }
}

export interface IMemorySecrets {
    store: MemorySecretStore;
    /** What the secret service logged, never with a value. */
    logged: Array<{ message: string; variant: string }>;
}

/**
 * A fresh memory store behind `SecretService.getInstance()` for each test of the enclosing
 * describe, taken away after each. Call the returned accessor inside a test.
 */
export function useMemorySecrets(): () => IMemorySecrets {
    let current: IMemorySecrets;
    let spy: { mockRestore: () => void } | undefined;
    beforeEach(() => {
        const store = new MemorySecretStore();
        const logged: IMemorySecrets['logged'] = [];
        current = { store, logged };
        const service = new SecretService({ store, log: (message, variant) => logged.push({ message, variant }) });
        spy = jest.spyOn(SecretService, 'getInstance').mockReturnValue(service);
    });
    afterEach(() => {
        spy?.mockRestore();
    });
    return () => current;
}
