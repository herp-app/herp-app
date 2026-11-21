import type { IAppOwnSettings } from "herp-types";
import type HerpConnect from "herp-connect";
import { isAxiosError } from "axios";

/**
 * @file Reading the app's own settings from the core (`GET /apps/self/settings`): the values an admin
 * set for the app in herp, with the plain value of each secret setting. Every read asks the core and
 * nothing is kept, not in the connector's cache and not in the configuration. A read the core does
 * not answer fails with an {@link AppSettingsError} that says why. A read asks the core once. The
 * core marks the app installed before it hands over the credentials and before it starts the
 * container, so an app can read its settings already at its first boot, and a 401 means the app is
 * really not installed.
 */

/**
 * Why the settings could not be read.
 *
 * - `notInstalled`: the app has no credentials yet, or the core does not take them (401), for
 *   example because the app was uninstalled. Without credentials, read the settings in `onReady`
 *   or later. Reading again after a 401 does not help.
 * - `refused`: the core says the key is not the app's own (403).
 * - `invalid`: the core refused the read with 400. Today this means the stored settings do not fit
 *   the app's settings schema. The message is the core's own. It names the setting and the rule,
 *   never a value. An admin has to fix them on the app page.
 * - `failed`: anything else, for example the core is not reachable.
 */
export type AppSettingsErrorReason = 'notInstalled' | 'refused' | 'invalid' | 'failed';

/** A read of the app's own settings that did not work. It never carries a setting value. */
export class AppSettingsError extends Error {
    constructor(
        public readonly reason: AppSettingsErrorReason,
        message: string,
        /** The http status the core answered, when it answered. */
        public readonly status?: number,
    ) {
        super(message);
        this.name = 'AppSettingsError';
    }
}

/** Where an app reads its own settings, below the connector's route prefix. */
export const OWN_SETTINGS_PATH = '/apps/self/settings';

/** The error a failed read becomes. Only the status and the core's reason are taken over. */
function settingsErrorOf(error: unknown): AppSettingsError {
    const response = isAxiosError(error) ? error.response : undefined;
    const status = response?.status;
    if (status === 401) {
        return new AppSettingsError('notInstalled', 'The core does not know this app as installed, for example after an uninstall.', status);
    }
    if (status === 403) {
        return new AppSettingsError('refused', 'The core refused to hand out the settings: the key is not the app\'s own.', status);
    }
    if (status === 400) {
        const data: unknown = response?.data;
        // The core's message already says what is wrong and who has to fix it, so it goes out as it is.
        const message = typeof data === 'object' && data !== null && 'message' in data && data.message
            ? String(data.message)
            : 'The core refused the settings read.';
        return new AppSettingsError('invalid', message, status);
    }
    const why = status ? `the core answered ${status}` : error instanceof Error ? error.message : String(error);
    return new AppSettingsError('failed', `Reading the settings failed: ${why}`, status);
}

/**
 * The app's own settings, read from the core with the app's api key: the stored values with
 * defaults filled, each secret setting as its plain value. Asks the core on every call and keeps
 * nothing, so a value an admin saved in the meantime is there on the next read. Without credentials
 * it does not ask at all.
 *
 * @throws AppSettingsError when the settings cannot be read, see {@link AppSettingsErrorReason}.
 */
export async function readOwnSettings<T extends object = Record<string, unknown>>(connector: HerpConnect): Promise<T> {
    if (!connector.config.apiKey) {
        throw new AppSettingsError('notInstalled', 'The app has no credentials yet. Read the settings in onReady or later.');
    }
    try {
        // Past the GET cache: the answer has to be fresh and its secrets must not wait there.
        const result = await connector.rest.get<IAppOwnSettings>(OWN_SETTINGS_PATH, undefined, { cache: false });
        return result.data.values as T;
    } catch (error) {
        throw settingsErrorOf(error);
    }
}
