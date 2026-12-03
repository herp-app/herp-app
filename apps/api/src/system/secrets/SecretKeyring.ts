import { createHash, randomBytes } from 'node:crypto';
import * as Fs from 'node:fs';
import * as Path from 'node:path';

/**
 * @file The keyring file of the secret store: one or more AES-256 keys, one of them active. The
 * file is JSON with mode 0600 in a 0700 folder. It is created exclusively, so two processes never
 * write two different keyrings, and an existing file is never replaced.
 */

/** The `format` of a keyring file, so a foreign JSON file is not taken for one. */
export const KEYRING_FORMAT = 'herp-secrets-keyring';

/** One key of the keyring, decoded. */
export interface ISecretKey {
    kid: string;
    key: Buffer;
}

/**
 * The keyring, decoded. Older keys stay for the rows they encrypted, until a key rotation. There is
 * no key rotation yet.
 */
export interface ISecretKeyringFile {
    active: ISecretKey;
    keys: Map<string, ISecretKey>;
}

/** The file's content, or why there is none to use. */
export type KeyringRead = { keyring: ISecretKeyringFile } | { failure: 'missing' | 'unreadable' | 'foreign' };

interface IStoredKeyring {
    format: string;
    version: number;
    active: string;
    keys: Array<{ kid: string; key: string; createdAt: string }>;
}

/** A key's id: a short digest of the key, so the database can name a key without holding it. */
export function secretKeyId(key: Buffer): string {
    return createHash('sha256').update('herp-secret-key\0').update(key).digest('hex').slice(0, 16);
}

/** Reads the keyring file. A wider mode than 0600 is tightened and reported through `warn`. */
export function readKeyring(file: string, warn: (message: string) => void): KeyringRead {
    let text: string;
    try {
        tightenMode(file, warn);
        text = Fs.readFileSync(file, 'utf8');
    } catch (error) {
        return { failure: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' };
    }
    const keyring = decode(text);
    return keyring ? { keyring } : { failure: 'foreign' };
}

/**
 * Creates the keyring file with one new key, or reads the file another process created first.
 * The file is written to a temp file and then linked to its name, which fails when the name
 * exists. So the first writer wins and nobody overwrites a keyring.
 */
export function createKeyring(file: string, warn: (message: string) => void): ISecretKeyringFile {
    const key = randomBytes(32);
    const kid = secretKeyId(key);
    const stored: IStoredKeyring = {
        format: KEYRING_FORMAT,
        version: 1,
        active: kid,
        keys: [{ kid, key: key.toString('base64'), createdAt: new Date().toISOString() }],
    };
    Fs.mkdirSync(Path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    try {
        Fs.writeFileSync(temp, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
        Fs.linkSync(temp, file);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw error;
        }
    } finally {
        Fs.rmSync(temp, { force: true });
    }
    const read = readKeyring(file, warn);
    if (!('keyring' in read)) {
        throw new Error(`The keyring ${file} could not be read back (${read.failure}).`);
    }
    return read.keyring;
}

function decode(text: string): ISecretKeyringFile | undefined {
    let stored: Partial<IStoredKeyring>;
    try {
        stored = JSON.parse(text) as Partial<IStoredKeyring>;
    } catch {
        return undefined;
    }
    if (stored?.format !== KEYRING_FORMAT || stored.version !== 1 || !Array.isArray(stored.keys)) {
        return undefined;
    }
    const keys = new Map<string, ISecretKey>();
    for (const entry of stored.keys) {
        if (typeof entry?.key !== 'string') {
            return undefined;
        }
        const key = Buffer.from(entry.key, 'base64');
        // The kid is computed, never trusted: a hand-edited file must not name a key for another.
        if (key.length !== 32 || secretKeyId(key) !== entry.kid) {
            return undefined;
        }
        keys.set(entry.kid, { kid: entry.kid, key });
    }
    const active = typeof stored.active === 'string' ? keys.get(stored.active) : undefined;
    return active ? { active, keys } : undefined;
}

function tightenMode(file: string, warn: (message: string) => void): void {
    // The permission bits of group and others are the low six of the mode; read arithmetically,
    // since the linter forbids bitwise operators.
    const mode = Fs.statSync(file).mode % 0o1000;
    if (mode % 0o100 !== 0) {
        Fs.chmodSync(file, 0o600);
        warn(`The secret keyring ${file} was readable by others (mode ${mode.toString(8)}); it is now 0600. If others on this host may have read it, every secret should be set again after a key rotation.`);
    }
}
