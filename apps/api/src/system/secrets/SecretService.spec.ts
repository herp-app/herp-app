import type { SecretKeyringState } from 'herp-types';
import nconf from 'nconf';
import SecretService from './SecretService.js';
import type { ISecretAddress, ISecretStore, SecretStatuses } from './ISecretStore.js';

/**
 * @file Tests for SecretService: it passes every operation to its store and writes the audit
 * lines, which name owner, path and actor but never the value. At boot it reports the config
 * warnings, also the one while external apps may have secret settings.
 */

class MemoryStore implements ISecretStore {
    values = new Map<string, string>();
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
    async reveal(address: ISecretAddress) { return this.values.get(this._key(address)); }
    async statuses(): Promise<SecretStatuses> { return new Map(); }
    confirmedAt?: Date;
    async recoveryInfo() { return { recoveryConfirmedAt: this.confirmedAt }; }
    async recoveryKit() { return '{"keys":"KIT"}'; }
    async confirmRecovery() { this.confirmedAt = new Date(); }
}

const OWNER = 'Content__email__mailboxes.6aeb2bbbf5bf3dd31e3f7fe2';
const ADDRESS: ISecretAddress = { owner: OWNER, path: ['password'] };

describe('SecretService', () => {
    let store: MemoryStore;
    let logged: Array<{ message: string, variant: string }>;
    let service: SecretService;

    beforeEach(() => {
        store = new MemoryStore();
        logged = [];
        service = new SecretService({ store, log: (message, variant) => logged.push({ message, variant }) });
    });

    it('logs who set, cleared and received a secret, never its value', async () => {
        await service.set(ADDRESS, 'hunter2', 'Content__system__users.6aeb2bbbf5bf3dd31e3f7fd8');
        expect(await service.reveal(ADDRESS, 'App.6aeb2bbbf5bf3dd31e3f7fe9')).toBe('hunter2');
        await service.clear(ADDRESS, 'Content__system__users.6aeb2bbbf5bf3dd31e3f7fd8');

        expect(logged.map((entry) => entry.message)).toEqual([
            `Secret password of ${OWNER} was set by Content__system__users.6aeb2bbbf5bf3dd31e3f7fd8.`,
            `Secret password of ${OWNER} was revealed to App.6aeb2bbbf5bf3dd31e3f7fe9.`,
            `Secret password of ${OWNER} was cleared by Content__system__users.6aeb2bbbf5bf3dd31e3f7fd8.`,
        ]);
        expect(JSON.stringify(logged)).not.toContain('hunter2');
    });

    it('does not log the core reading a secret for itself, nor a reveal of nothing', async () => {
        await service.set(ADDRESS, 'hunter2', 'system');
        logged.length = 0;
        await service.reveal(ADDRESS);
        await service.reveal({ owner: OWNER, path: ['other'] }, 'App.6aeb2bbbf5bf3dd31e3f7fe9');
        expect(logged).toEqual([]);
    });

    it('logs removing the secrets of an owner only when there were some', async () => {
        await service.clearOwner(OWNER, 'system');
        expect(logged).toEqual([]);
        await service.set(ADDRESS, 'hunter2', 'system');
        await service.clearOwner(OWNER, 'system');
        expect(logged[1].message).toBe(`1 secret(s) of ${OWNER} were removed by system.`);
    });

    it('reports a missing or foreign keyring at boot as an error', async () => {
        store.keyringState = 'key-missing';
        await service.reportAtBoot();
        store.keyringState = 'key-mismatch';
        await service.reportAtBoot();
        store.keyringState = 'none';
        await service.reportAtBoot();
        expect(logged.map((entry) => entry.variant)).toEqual(['error', 'error']);
    });

    it('hands out the recovery kit until it is confirmed, and logs both without the keys', async () => {
        expect(await service.recoveryKit('admin')).toBe('{"keys":"KIT"}');
        await service.confirmRecovery('admin');
        await expect(service.recoveryKit('admin')).rejects.toThrow('already confirmed');
        expect(logged.map((entry) => entry.message)).toEqual([
            'The secret recovery kit was downloaded by admin.',
            'The secret recovery kit was confirmed as kept safe by admin.',
        ]);
        expect((await service.status())).toMatchObject({ state: 'ready', recoveryKit: true, recoveryConfirmedAt: expect.any(String) });
    });

    it('warns once at boot while external apps may have secret settings', async () => {
        store.confirmedAt = new Date();
        try {
            nconf.set('secrets', { externalApps: true });
            await service.reportAtBoot();
        } finally {
            nconf.set('secrets', undefined);
        }
        expect(logged).toEqual([expect.objectContaining({ variant: 'warning', message: expect.stringMatching(/secrets\.externalApps is on.*connection from each of these apps to herp.*https or stays inside a trusted network/) })]);
        logged = [];
        await service.reportAtBoot();
        expect(logged).toEqual([]);
    });

    it('reminds at boot of a kit that is not confirmed', async () => {
        await service.reportAtBoot();
        expect(logged).toEqual([expect.objectContaining({ variant: 'warning', message: expect.stringContaining('not confirmed') })]);
    });
});
