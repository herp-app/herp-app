import type { IAppSettingsChanged } from 'herp-types';
import type App from '../model/App.js';
import Axios from 'axios';
import * as Crypto from 'crypto';
import { APP_SETTINGS_CHANGED_PATH } from 'herp-types';
import { coreSignatureHeader, coreSigningString } from 'herp-types/utils';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import UserService from '../../user/UserService.js';
import { appUserEmail } from '../model/appUser.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file Tell a running app that an admin saved its settings, so it can act at once (for example
 * write a new config for a sidecar into a shared volume). The core POSTs to the app's
 * `/install/settings-changed` on its core-facing port. The call is signed with the api key the app
 * holds, in the scheme the app signs its own calls to the core with (herp-types/utils
 * coreSignature). So the SDK can tell it comes from the core. The body names only the app and the
 * time. No value and no secret is sent. The app reads them itself with `app.settings()`.
 *
 * Best effort. Only an installed app that runs is called. A managed app whose container is not
 * running reads its settings when it starts again. An app without this route (an older SDK, or an
 * app not built on herp-app) answers 404 or 405. It is skipped without a warning. An app that
 * answers with another error, does not answer in time, or holds no key is a warning in the system
 * log, never an error. The caller does not wait for this (see AppSettingsService.save).
 */

export type SettingsChangedOutcome = 'sent' | 'skipped' | 'failed';

/** How long the core waits for the app. The app only has to take the call, not to finish its work. */
export const SETTINGS_CHANGED_TIMEOUT_MS = 5000;

export interface INotifySettingsChangedOptions {
    /** The api key the app holds. Default: the newest live key of the app's own user. */
    credentials?: (app: App) => Promise<{ keyId: string; secret: string } | undefined>;
    now?: () => Date;
    timeoutMs?: number;
}

/** The newest live api key of the app's own user. */
function appApiKey(app: App): Promise<{ keyId: string; secret: string } | undefined> {
    return UserService.getInstance().getAppApiKey(appUserEmail(app.name));
}

/** Whether the app runs now: installed with an address, and a managed one with a running container. */
function isRunning(app: App): boolean {
    if (app.values.installed !== true || !app.host || !app.port) {
        return false;
    }
    return !app.managed || app.containerStatus === 'running';
}

/** The answers of an app that has no settings-changed route. Such an app does not take the call. */
const NO_ROUTE_STATUSES: ReadonlyArray<number> = [404, 405];

/** Whether the app answered that it has no such route. */
function hasNoRoute(error: unknown): boolean {
    return Axios.isAxiosError(error) && NO_ROUTE_STATUSES.includes(error.response?.status ?? 0);
}

/** Why the call did not reach the app, in words for the log. */
function reasonOf(error: unknown): string {
    if (Axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
            // The core signs with the newest key of the app user. An app that still holds an
            // older key refuses it.
            return 'it answered with HTTP 401 (the app may hold an older api key than the newest one)';
        }
        return error.response ? `it answered with HTTP ${error.response.status}` : `it did not answer (${error.code ?? error.message})`;
    }
    return errorMessage(error);
}

/**
 * Send the call to the app. It never throws. The outcome says whether it was sent, skipped (the app
 * does not run or has no such route) or failed (logged as a warning).
 */
export async function notifySettingsChanged(app: App, options: INotifySettingsChangedOptions = {}): Promise<SettingsChangedOutcome> {
    if (!isRunning(app)) {
        return 'skipped';
    }
    const warn = (reason: string): SettingsChangedOutcome => {
        SystemLogMessageService.getInstance().log({
            message: `The app "${app.name}" was not told that its settings changed: ${reason}. It reads the new settings the next time it asks for them.`,
            variant: 'warning',
            source: 'server',
            category: 'administration',
            readableOnUi: false,
        });
        return 'failed';
    };

    try {
        const key = await (options.credentials ?? appApiKey)(app);
        if (!key) {
            return warn('the app holds no api key the core could sign the call with');
        }
        const now = (options.now ?? (() => new Date()))();
        const url = new URL(APP_SETTINGS_CHANGED_PATH, `http://${app.host}:${app.port}`);
        const date = now.toUTCString();
        const signed = coreSigningString({ method: 'POST', path: url.pathname, host: url.host, date });
        const signature = Crypto.createHmac('sha256', key.secret).update(signed).digest('base64');
        const body: IAppSettingsChanged = { app: app._hid.toString(), changedAt: now.toISOString() };
        await Axios.post(url.toString(), body, {
            timeout: options.timeoutMs ?? SETTINGS_CHANGED_TIMEOUT_MS,
            headers: {
                Date: date,
                Authorization: coreSignatureHeader({ keyId: key.keyId, signature }),
            },
        });
        return 'sent';
    } catch (error) {
        if (hasNoRoute(error)) {
            return 'skipped';
        }
        return warn(reasonOf(error));
    }
}
