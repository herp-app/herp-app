import * as Fs from 'node:fs';
import * as Os from 'node:os';
import * as Path from 'node:path';
import { jest } from '@jest/globals';
import type { SystemLogVariant } from 'herp-types';
import CronService from '../cron/CronService.js';
import CloudAuditLog, { CLOUD_AUDIT_MAX_PATH_LENGTH, CLOUD_AUDIT_RETENTION_JOB } from './CloudAuditLog.js';
import type { ICloudAuditEntry } from './CloudAuditLog.js';

const DAY = 24 * 60 * 60 * 1000;

function linesOf(file: string): Array<ICloudAuditEntry> {
    return Fs.readFileSync(file, 'utf-8').trim().split('\n').map((line) => JSON.parse(line) as ICloudAuditEntry);
}

/**
 * The tunnel audit: a JSON line per request in a daily file, nothing of the payload, the caller only
 * where the request got through, and the files of past days kept for the retention only.
 */
describe('CloudAuditLog', () => {
    let root: string;
    let now: number;
    let retentionDays: number;
    let lifecycle: Array<{ message: string; variant: SystemLogVariant }>;
    let audit: CloudAuditLog;

    beforeEach(() => {
        root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'cloud-connect-audit-'));
        now = Date.parse('2026-10-15T08:30:00.000Z');
        retentionDays = 90;
        lifecycle = [];
        audit = new CloudAuditLog({ logDir: root, now: () => now, retentionDays: () => retentionDays, log: (message, variant) => lifecycle.push({ message, variant }) });
    });

    afterEach(() => {
        Fs.rmSync(root, { recursive: true, force: true });
    });

    it('appends one line per request to the file of its UTC day', async () => {
        audit.record({ id: 'a', method: 'GET', path: '/api/users/info', keyId: '0123456789abcdef01234567', userHid: 'Content__system__users.6ace02129dfd2ab0d4abfe30', status: 200, ms: 12, outcome: 'answered' });
        audit.record({ id: 'b', via: 'cloud.herp.app', method: 'POST', path: '/api/content/his/order', keyId: '0123456789abcdef01234567', status: 201, ms: 30, outcome: 'answered' });
        now = Date.parse('2026-10-16T00:00:01.000Z');
        audit.record({ id: 'c', status: 400, ms: 0, outcome: 'refused:envelope-invalid' });
        await audit.flush();

        expect(linesOf(Path.join(root, 'cloud-tunnel-2026-10-15.log'))).toEqual([
            { at: '2026-10-15T08:30:00.000Z', id: 'a', method: 'GET', path: '/api/users/info', keyId: '0123456789abcdef01234567', userHid: 'Content__system__users.6ace02129dfd2ab0d4abfe30', status: 200, ms: 12, outcome: 'answered' },
            { at: '2026-10-15T08:30:00.000Z', id: 'b', via: 'cloud.herp.app', method: 'POST', path: '/api/content/his/order', keyId: '0123456789abcdef01234567', status: 201, ms: 30, outcome: 'answered' },
        ]);
        expect(linesOf(Path.join(root, 'cloud-tunnel-2026-10-16.log'))).toEqual([
            { at: '2026-10-16T00:00:01.000Z', id: 'c', status: 400, ms: 0, outcome: 'refused:envelope-invalid' },
        ]);
    });

    it('names the caller only for an answer below 400', async () => {
        const caller = 'Content__system__users.6ace02129dfd2ab0d4abfe30';
        audit.record({ id: 'ok', keyId: 'k', userHid: caller, status: 304, ms: 1, outcome: 'answered' });
        audit.record({ id: 'denied', keyId: 'k', userHid: caller, status: 401, ms: 1, outcome: 'answered' });
        audit.record({ id: 'forbidden', keyId: 'k', userHid: caller, status: 403, ms: 1, outcome: 'refused:forbidden' });
        audit.record({ id: 'late', keyId: 'k', userHid: caller, status: 504, ms: 30_000, outcome: 'timeout' });
        await audit.flush();

        const lines = linesOf(audit.fileFor(now));
        expect(lines.map((line) => [line.id, line.userHid])).toEqual([['ok', caller], ['denied', undefined], ['forbidden', undefined], ['late', undefined]]);
        expect(lines.every((line) => line.keyId === 'k')).toBe(true);
    });

    it('keeps the first 256 characters of a path', async () => {
        const long = `/x${'a'.repeat(8_000)}`;
        audit.record({ id: 'long', method: 'GET', path: long, status: 404, ms: 0, outcome: 'refused:path-not-allowed' });
        audit.record({ id: 'short', method: 'GET', path: '/api/users/info', status: 200, ms: 1, outcome: 'answered' });
        await audit.flush();

        const [cut, kept] = linesOf(audit.fileFor(now));
        expect(cut.path).toBe(`${long.slice(0, CLOUD_AUDIT_MAX_PATH_LENGTH)}…`);
        expect(Object.keys(cut)).toEqual(['at', 'id', 'method', 'path', 'status', 'ms', 'outcome']);
        expect(kept.path).toBe('/api/users/info');
    });

    it('drops the lines a flood brings beyond the queue, and reports how many once it keeps up', async () => {
        const bounded = new CloudAuditLog({ logDir: root, now: () => now, retentionDays: () => 90, log: (message, variant) => lifecycle.push({ message, variant }), maxQueuedLines: 10 });
        for (let index = 0; index < 25; index++) {
            bounded.record({ id: `flood-${index}`, status: 404, ms: 0, outcome: 'refused:path-not-allowed' });
        }
        expect(lifecycle).toEqual([]);
        await bounded.flush();

        bounded.record({ id: 'after', status: 200, ms: 1, outcome: 'answered' });
        await bounded.flush();
        expect(linesOf(bounded.fileFor(now)).map((line) => line.id)).toEqual([...Array.from({ length: 10 }, (_, index) => `flood-${index}`), 'after']);
        expect(lifecycle).toEqual([{ message: '15 lines of the herp Cloud audit were dropped: the tunnel brought requests faster than the audit file could take them.', variant: 'warning' }]);
    });

    it('drops the files older than the retention with the first line of a day', async () => {
        for (const day of ['2026-07-16', '2026-07-17', '2026-10-14']) {
            Fs.writeFileSync(Path.join(root, `cloud-tunnel-${day}.log`), '{}\n');
        }
        Fs.writeFileSync(Path.join(root, 'server-2026-01-01.log'), '{}\n');

        audit.record({ id: 'a', status: 200, ms: 1, outcome: 'answered' });
        await audit.flush();
        expect(Fs.readdirSync(root).sort()).toEqual(['cloud-tunnel-2026-07-17.log', 'cloud-tunnel-2026-10-14.log', 'cloud-tunnel-2026-10-15.log', 'server-2026-01-01.log']);

        // The retention is read when it prunes; a shorter one takes effect with the next day.
        retentionDays = 1;
        audit.record({ id: 'b', status: 200, ms: 1, outcome: 'answered' });
        await audit.flush();
        expect(Fs.readdirSync(root)).toContain('cloud-tunnel-2026-07-17.log');
        now += DAY;
        audit.record({ id: 'c', status: 200, ms: 1, outcome: 'answered' });
        await audit.flush();
        expect(Fs.readdirSync(root).sort()).toEqual(['cloud-tunnel-2026-10-15.log', 'cloud-tunnel-2026-10-16.log', 'server-2026-01-01.log']);
    });

    it('keeps writing after a failed write', async () => {
        const folder = Path.join(root, 'later');
        Fs.writeFileSync(folder, 'a file where the folder should be');
        const later = new CloudAuditLog({ logDir: folder, now: () => now, retentionDays: () => 90 });
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            later.record({ id: 'a', status: 200, ms: 1, outcome: 'answered' });
            await later.flush();
            expect(consoleError).toHaveBeenCalled();
        } finally {
            consoleError.mockRestore();
        }

        Fs.rmSync(folder);
        later.record({ id: 'b', status: 200, ms: 1, outcome: 'answered' });
        await later.flush();
        expect(linesOf(later.fileFor(now)).map((line) => line.id)).toEqual(['b']);
    });

    it('prunes daily on its own, also while no request writes a line', async () => {
        Fs.writeFileSync(Path.join(root, 'cloud-tunnel-2026-01-01.log'), '{}\n');
        const register = jest.spyOn(CronService.getInstance(), 'register').mockImplementation(() => undefined);
        try {
            audit.init();
            const [[job]] = register.mock.calls;
            expect(job).toMatchObject({ name: CLOUD_AUDIT_RETENTION_JOB, schedule: '40 3 * * *', runOnInit: true });
            await job.handler();
        } finally {
            register.mockRestore();
        }
        expect(Fs.readdirSync(root)).toEqual([]);
    });

    it('sends lifecycle events to the system log', () => {
        audit.lifecycle('Connected to herp Cloud.', 'success');
        expect(lifecycle).toEqual([{ message: 'Connected to herp Cloud.', variant: 'success' }]);
    });
});
