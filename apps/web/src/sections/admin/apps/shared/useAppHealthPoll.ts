import type { IApp } from "herp-types";
import { useCallback, useState } from "react";
import useSystemEvents from "../../../../utils/socket/useSystemEvents";
import { getHid } from "../../../../utils/helper";
import { APP_HEALTH_POLL_WINDOW, appShouldComeUp } from "./appQueries";

/**
 * @file The short health poll of the app page. An `app:state` event for this app starts it, and
 * the hook returns the time until which the health is asked again (for AppHealthIndicator's
 * `pollUntil`). It listens to the hid of the record, the same string the server sends. The poll
 * only runs while the app should come up, so a stop or an uninstall does not poll for a minute.
 */

/** The poll deadline for the health of this app, or undefined when there is no poll. */
export default function useAppHealthPoll(app: IApp | undefined): number | undefined {
    const appId = app ? getHid(app._hid) : "";
    const [pollUntil, setPollUntil] = useState<number>();
    const startPoll = useCallback(() => setPollUntil(Date.now() + APP_HEALTH_POLL_WINDOW), []);
    // Without a record the source is ["app", ""], which no event matches.
    useSystemEvents(["app", appId], ["state"], startPoll);
    return appShouldComeUp(app) ? pollUntil : undefined;
}
