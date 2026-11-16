import { jest } from '@jest/globals';
import type { IAppSettingsChanged } from 'herp-types';
import type { IApp } from '../model/App.js';
import type App from '../model/App.js';
import type { AddressInfo } from 'net';
import * as Crypto from 'crypto';
import * as Http from 'http';
import { APP_SETTINGS_CHANGED_PATH } from 'herp-types';
import { CORE_SIGNED_HEADERS, coreSigningString, parseSignatureHeader } from 'herp-types/utils';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import { setupApps } from '../../../../test/appsHarness.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import AppSchema from '../model/AppSchema.js';
import { notifySettingsChanged } from './notifySettingsChanged.js';

/**
 * @file Spec of the call that tells a running app its settings were saved: a POST to
 * `/install/settings-changed`, signed with the api key the app holds the way herp-connect signs the
 * app's own calls (method, path, host and date), with a body that names the app and the time and
 * no setting value. Only an installed app that runs is called. An app without the route (it answers
 * 404 or 405) is skipped with no warning. An app that answers with another error, does not answer,
 * or holds no key is a warning in the system log and never an error. A 401 says the app may hold an
 * older key.
 */

/** One request the fake app received. */
interface IReceived {
    method?: string;
    url?: string;
    headers: Http.IncomingHttpHeaders;
    body: string;
}

const KEY = { keyId: '657b2407a7c3fb2008e1c2aa', secret: 'app-secret' };

describe('notifySettingsChanged', () => {

    setupApps([]);

    let server: Http.Server;
    let received: Array<IReceived>;
    let status: number;
    let port: number;

    beforeEach(async () => {
        received = [];
        status = 204;
        server = Http.createServer((request, response) => {
            let body = '';
            request.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
            request.on('end', () => {
                received.push({ method: request.method, url: request.url, headers: request.headers, body });
                response.statusCode = status;
                response.end();
            });
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        port = (server.address() as AddressInfo).port;
    });

    afterEach(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    function appWith(values: Partial<IApp>): App {
        return new AppSchema().build({ ...ConfigurationGenerator.apps.app(), host: '127.0.0.1', port, installed: true, ...values });
    }

    const credentials = async () => KEY;

    it('posts a signed call that names the app and the time, and no value', async () => {
        const app = appWith({ managed: true, containerStatus: 'running' });
        const now = new Date('2026-11-15T20:00:00.000Z');

        expect(await notifySettingsChanged(app, { credentials, now: () => now })).toBe('sent');

        expect(received).toHaveLength(1);
        const [call] = received;
        expect(call.method).toBe('POST');
        expect(call.url).toBe(APP_SETTINGS_CHANGED_PATH);
        const body: IAppSettingsChanged = { app: app._hid.toString(), changedAt: now.toISOString() };
        expect(JSON.parse(call.body)).toEqual(body);

        // The app checks it exactly like this: the HMAC of the signed text with its own secret.
        const signature = parseSignatureHeader(call.headers.authorization);
        expect(signature).toMatchObject({ keyId: KEY.keyId, algorithm: 'hmac-sha256', headers: CORE_SIGNED_HEADERS });
        expect(call.headers.date).toBe(now.toUTCString());
        const signed = coreSigningString({ method: 'POST', path: String(call.url), host: String(call.headers.host), date: String(call.headers.date) });
        expect(signature?.signature).toBe(Crypto.createHmac('sha256', KEY.secret).update(signed).digest('base64'));
    });

    it('calls an app the core does not run, when it is installed', async () => {
        expect(await notifySettingsChanged(appWith({ managed: false }), { credentials })).toBe('sent');
        expect(received).toHaveLength(1);
    });

    it('calls no app that is not installed or does not run', async () => {
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

        expect(await notifySettingsChanged(appWith({ installed: false }), { credentials })).toBe('skipped');
        expect(await notifySettingsChanged(appWith({ managed: true, containerStatus: 'exited' }), { credentials })).toBe('skipped');
        expect(await notifySettingsChanged(appWith({ managed: true, containerStatus: undefined }), { credentials })).toBe('skipped');

        expect(received).toHaveLength(0);
        expect(log).not.toHaveBeenCalled();
        log.mockRestore();
    });

    it('logs a warning and does not throw when the app answers with an error', async () => {
        status = 500;
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
        const app = appWith({});

        expect(await notifySettingsChanged(app, { credentials })).toBe('failed');

        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toMatchObject({ variant: 'warning', category: 'administration' });
        expect(log.mock.calls[0][0].message).toContain(app.name);
        expect(log.mock.calls[0][0].message).toContain('500');
        log.mockRestore();
    });

    it('says in the warning that a refused signature can mean an older key', async () => {
        status = 401;
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

        expect(await notifySettingsChanged(appWith({}), { credentials })).toBe('failed');

        expect(log.mock.calls[0][0].message).toContain('older api key');
        log.mockRestore();
    });

    // An app on an older SDK, or one not built on herp-app, has no such route. That is not an
    // error, so a save must not leave a warning for it every time.
    it('skips an app that has no such route, without a warning', async () => {
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

        for (const answer of [404, 405]) {
            status = answer;
            expect(await notifySettingsChanged(appWith({}), { credentials })).toBe('skipped');
        }

        expect(received).toHaveLength(2);
        expect(log).not.toHaveBeenCalled();
        log.mockRestore();
    });

    it('logs a warning and does not throw when the app does not answer', async () => {
        // A port nobody listens on any more.
        const gone = Http.createServer();
        await new Promise<void>((resolve) => gone.listen(0, '127.0.0.1', resolve));
        const gonePort = (gone.address() as AddressInfo).port;
        await new Promise<void>((resolve) => gone.close(() => resolve()));
        const app = appWith({ port: gonePort });
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

        expect(await notifySettingsChanged(app, { credentials })).toBe('failed');
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toMatchObject({ variant: 'warning' });
        log.mockRestore();
    });

    it('logs a warning and calls nothing when the app holds no api key', async () => {
        const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

        expect(await notifySettingsChanged(appWith({}), { credentials: async () => undefined })).toBe('failed');

        expect(received).toHaveLength(0);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toMatchObject({ variant: 'warning' });
        log.mockRestore();
    });
});
