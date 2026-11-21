import EventLogService from '../../eventLogs/EventLogService.js';
import { consoleWarn } from '../../utils/helper.js';
import { errorMessage } from '../../utils/errorMessage.js';

/**
 * @file The `app:state` announcement. A lifecycle step sends it at its end when it changed the
 * state of an app: install, update swap, uninstall, redeploy, start, stop and restart, the boot
 * reconcile and the hourly update sweep (only when it changed a pending update). An open browser
 * then loads the app's page, its health and its container state again. A step that fails after it
 * already changed the container sends it too, so open pages do not keep a stale state.
 *
 * It is a separate event from `app:update`, which `persistApp` sends on every write. Some GET
 * requests (the install and update reviews) write the record too, so a browser that reloaded on
 * `app:update` would load the review again and again. This event is never sent from `persistApp`.
 */

/** The event name a browser listens for. */
export const APP_STATE_EVENT = 'app:state';

/**
 * Tell every listener that the state of the app with this hid changed. A missing hid sends
 * nothing. A failing emit only logs: the announcement must never break the step that sends it.
 */
export function announceAppState(appHid: string): void {
    if (!appHid) {
        return;
    }
    try {
        EventLogService.getInstance().emit({
            source: ['app', appHid],
            action: 'state',
            name: APP_STATE_EVENT,
            payload: { content: appHid },
        });
    } catch (error) {
        consoleWarn(`Announcing the new state of app "${appHid}" failed: ${errorMessage(error)}`);
    }
}
