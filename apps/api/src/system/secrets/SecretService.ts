import type { ISecretStoreStatus, SecretKeyringState } from 'herp-types';
import MongoAdapter from '../../adapters/MongoAdapter.js';
import { getSecretsConfig } from '../../serverconfig/index.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import { SecretStoreError, joinSecretPath } from './ISecretStore.js';
import type { ISecretAddress, ISecretStore, SecretStatuses } from './ISecretStore.js';
import LocalSecretStore from './LocalSecretStore.js';

/**
 * @file The only place in the core that handles secret values in plain text. It has no permission
 * checks: its callers (resolvers, the api key check) decide who may do what. Every change and every
 * reveal to someone is written to the system log in the category `secret`, never with the value.
 */

/** Who is told about secret events: the system log when not given. */
type SecretLog = (message: string, variant: 'info' | 'warning' | 'error') => void;

export interface ISecretServiceOptions {
    store: ISecretStore & { init?: () => Promise<void> };
    log?: SecretLog;
}

class SecretService {
    private static instance: SecretService;

    private readonly _store: ISecretStore & { init?: () => Promise<void> };
    private readonly _log: SecretLog;

    public static getInstance(): SecretService {
        if (!SecretService.instance) {
            const log = defaultLog;
            SecretService.instance = new SecretService({
                store: new LocalSecretStore({
                    db: () => MongoAdapter.getInstance().getNativeDb(),
                    keyPath: () => getSecretsConfig().keyPath,
                    log,
                }),
                log,
            });
        }
        return SecretService.instance;
    }

    constructor(options: ISecretServiceOptions) {
        this._store = options.store;
        this._log = options.log ?? defaultLog;
    }

    /** Prepares the store (its indexes). Called at boot right after the database connects. */
    public async init(): Promise<void> {
        await this._store.init?.();
    }

    public async state(): Promise<SecretKeyringState> {
        return this._store.state();
    }

    /** Stores a value. `actor` names who set it (a user hid, an app, `system`). */
    public async set(address: ISecretAddress, value: string, actor: string): Promise<void> {
        await this._store.set(address, value, actor);
        this._log(`Secret ${describe(address)} was set by ${actor}.`, 'info');
    }

    public async clear(address: ISecretAddress, actor: string): Promise<void> {
        await this._store.clear(address);
        this._log(`Secret ${describe(address)} was cleared by ${actor}.`, 'info');
    }

    public async clearOwner(owner: string, actor: string): Promise<void> {
        const count = await this._store.clearOwner(owner);
        if (count > 0) {
            this._log(`${count} secret(s) of ${owner} were removed by ${actor}.`, 'info');
        }
    }

    /**
     * The plain value, or undefined when none is stored. `revealedTo` names who receives it (an
     * app); the reveal is then logged and noted on the row. The core's own reads, such as the api
     * key check on every request, pass nothing and are not logged.
     */
    public async reveal(address: ISecretAddress, revealedTo?: string): Promise<string | undefined> {
        const value = await this._store.reveal(address, revealedTo);
        if (revealedTo && value !== undefined) {
            this._log(`Secret ${describe(address)} was revealed to ${revealedTo}.`, 'info');
        }
        return value;
    }

    public async statuses(owners: ReadonlyArray<string>): Promise<SecretStatuses> {
        return this._store.statuses(owners);
    }

    /** The keyring's state and the recovery kit's, for the System Manager. */
    public async status(): Promise<ISecretStoreStatus> {
        const info = await this._store.recoveryInfo?.();
        return {
            state: await this._store.state(),
            keyringCreatedAt: info?.keyringCreatedAt?.toISOString(),
            recoveryConfirmedAt: info?.recoveryConfirmedAt?.toISOString(),
            recoveryConfirmedBy: info?.recoveryConfirmedBy,
            recoveryKit: typeof this._store.recoveryKit === 'function',
        };
    }

    /**
     * The recovery kit, handed out only until an administrator confirmed that it is kept safe:
     * after that, a further copy would only be one more place the keys could leak from.
     */
    public async recoveryKit(actor: string): Promise<string> {
        if (!this._store.recoveryKit) {
            throw new SecretStoreError('ready', 'This secret store has no recovery kit.');
        }
        if ((await this._store.recoveryInfo?.())?.recoveryConfirmedAt) {
            throw new SecretStoreError('ready', 'The recovery kit was already confirmed as kept safe and is not handed out again. Use the kept copy or the keyring backup.');
        }
        const kit = await this._store.recoveryKit();
        this._log(`The secret recovery kit was downloaded by ${actor}.`, 'warning');
        return kit;
    }

    public async confirmRecovery(actor: string): Promise<void> {
        if (!this._store.confirmRecovery) {
            throw new SecretStoreError('ready', 'This secret store has no recovery kit.');
        }
        await this._store.confirmRecovery(actor);
        this._log(`The secret recovery kit was confirmed as kept safe by ${actor}.`, 'info');
    }

    /**
     * Reports, once per boot, what the configuration and the keyring look like: config warnings,
     * and a keyring that is missing or foreign, because the secrets cannot be read then.
     */
    public async reportAtBoot(): Promise<void> {
        for (const message of getSecretsConfig().warnings) {
            this._log(message, 'warning');
        }
        const state = await this._store.state();
        if (state === 'key-missing') {
            this._log('The secret keyring cannot be read, so no secret can be read or written. Restore it from its backup or the recovery kit.', 'error');
        } else if (state === 'key-mismatch') {
            this._log('The secret keyring holds other keys than this database names, so stored secrets cannot be read. Restore the right keyring file.', 'error');
        } else if (state === 'ready' && !(await this._store.recoveryInfo?.())?.recoveryConfirmedAt) {
            this._log('The secret recovery kit is not confirmed yet. Download it in the System Manager and keep it safe.', 'warning');
        }
    }
}

function describe(address: ISecretAddress): string {
    return `${joinSecretPath(address.path)} of ${address.owner}`;
}

function defaultLog(message: string, variant: 'info' | 'warning' | 'error'): void {
    SystemLogMessageService.getInstance().log({ message, variant, source: 'server', category: 'secret', readableOnUi: false });
}

export default SecretService;
