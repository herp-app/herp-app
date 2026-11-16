import type { IAppHealth, IAppHealthStatus } from 'herp-types';
import Axios from 'axios';
import type AppService from '../AppService.js';

/**
 * @file Is the app answering? The probe behind the online indicator.
 *
 * Never throws on a dead app: offline is a normal answer here, and the caller renders it rather
 * than an error. Bounded like every other call into an app — silence for five seconds is offline.
 */

/** How long the core waits for the health answer of an app. */
const HEALTH_TIMEOUT_MS = 5000;

/**
 * On-demand liveness probe. Pings the app's auto-registered
 * GET /health and reports whether it answered. Never throws on a
 * dead app — an offline result is a normal answer here, so the
 * caller (UI indicator) gets a structured `{online:false, message}`
 * instead of an error to render.
 *
 * @param {string} id identification of a registered app
 */
export async function checkHealth(service: AppService, id: string): Promise<IAppHealthStatus> {
    const app = service.requireAppById(id);
    const checkedAt = new Date().toISOString();

    try {
        const response = await Axios.get<IAppHealth>(
            `http://${app.host}:${app.port}/health`,
            { timeout: HEALTH_TIMEOUT_MS },
        );
        return { online: true, health: response.data, checkedAt };
    } catch (e) {
        const message = e instanceof Error ? e.message : "App did not respond";
        return { online: false, message, checkedAt };
    }
}
