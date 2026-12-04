import type { IApp, IAppHealthStatus } from "herp-types";
import { queryClient } from "../../../../utils/queryClient";

/**
 * @file The react-query keys of an app that several places read, and `refreshAppQueries`, which
 * loads them again when the server sends `app:state` (an install, update, uninstall, redeploy,
 * start or stop changed the app). It is called from one place only, the global event hook
 * `useLiveQueryRefresh`. Also the rules for the short health poll after such a change: how often it
 * asks, and for which app it runs at all. And the path and key of the review of the features of an
 * installed app, the refusals its readers expect, and `forgetFeatureReviewChoices`, which drops its
 * reviews of a choice.
 */

/** The record of one app, as the app page reads it. */
export const appQueryKey = (appId: string): [string] => [`/apps/${appId}`];

/** The health of one app. The page, the apps table and the admin dashboard card share it. */
export const appHealthQueryKey = (appId: string): [string] => [`/apps/${appId}/health`];

/** The live docker state of a managed app's container. */
export const appContainerQueryKey = (appId: string): [string] => [`/apps/${appId}/container`];

/** The ports of an app. The lifecycle card's summary and the ports editor read one cache entry,
 *  so a save in the editor updates the line in the card. */
export const portsQueryKey = (appId: string): [string] => [`/apps/${appId}/ports`];

/** The readme, documentation and release note of the running version of an app. */
export const appDocsQueryKey = (appId: string): [string] => [`/apps/${appId}/docs`];

/**
 * The install review of an app. The review GET does more than read: the server stores what the
 * operator saw, and the install or update POST is checked against it. So a review must not be
 * loaded again behind the operator's back.
 */
export const appInstallReviewQueryKey = (appId: string): [string] => [`/apps/install/${appId}`];

/** The pending updates of all apps, for the badges in the list and on the dashboard. */
export const APP_UPDATES_QUERY_KEY: [string] = ["/apps/updates"];

/** The apps of the marketplace, each marked when it was added or installed. */
export const APP_MARKETPLACE_QUERY_KEY: [string] = ["/apps/marketplace"];

/** How long a health answer counts as fresh. */
export const APP_HEALTH_STALE_TIME = 30_000;

/** How often the health is asked again while a poll runs. */
export const APP_HEALTH_POLL_INTERVAL = 2_000;

/** How long the app page polls the health after the app's state changed. */
export const APP_HEALTH_POLL_WINDOW = 60_000;

/** How often the apps list asks for the pending updates. */
export const APP_UPDATES_POLL_INTERVAL = 120_000;

/** How often the lifecycle card asks for the state of the container. */
export const APP_CONTAINER_POLL_INTERVAL = 5_000;

/** How often the state of a running task is asked. */
export const APP_TASK_POLL_INTERVAL = 3_000;

/** How often the core update wizard asks whether the new core answers. */
export const CORE_UPDATE_POLL_INTERVAL = 3_000;

/** How long the docs of an app count as fresh. */
export const APP_DOCS_STALE_TIME = 60_000;

/**
 * The refetch interval of a health query. Without a deadline it never polls. With one it polls
 * while the app is not online yet and the deadline is still ahead, so a container that is starting
 * shows up as online without a manual re-check.
 */
export function appHealthPollInterval(
    data: Pick<IAppHealthStatus, "online"> | undefined,
    pollUntil: number | undefined,
    now: number = Date.now(),
): number | false {
    if (pollUntil === undefined || now >= pollUntil || data?.online === true) {
        return false;
    }
    return APP_HEALTH_POLL_INTERVAL;
}

/**
 * Whether the app should come up after its state changed, so a health poll makes sense. An app
 * that is not installed, or a managed app whose container does not run (stopped, removed), stays
 * offline, and polling it for a minute would only send useless requests.
 */
export function appShouldComeUp(app: Pick<IApp, "installed" | "managed" | "containerStatus"> | undefined): boolean {
    if (!app?.installed) {
        return false;
    }
    return !app.managed || app.containerStatus === "running";
}

/**
 * Load again what changes when the state of an app changes: its record, health, container state,
 * ports and docs, the list of pending updates and the marketplace. Settings, the update check and the reviews stay as
 * they are. A review GET stores what the operator saw, and the settings form would lose what was typed.
 * The one review loaded again is the review of the features without a choice: it stores nothing.
 */
export function refreshAppQueries(appId: string): Promise<void> {
    if (!appId) {
        return Promise.resolve();
    }
    const keys = [
        appQueryKey(appId),
        appHealthQueryKey(appId),
        appContainerQueryKey(appId),
        portsQueryKey(appId),
        // The features of an installed app, as the app page shows them. This GET writes nothing and
        // arms no consent, so it is safe to load again, unlike the install and update reviews.
        appFeatureReviewQueryKey(appId),
        // An update or a redeploy runs another image, with its own docs.
        appDocsQueryKey(appId),
        APP_UPDATES_QUERY_KEY,
        // The marketplace marks the apps that were added or installed.
        APP_MARKETPLACE_QUERY_KEY,
    ];
    // Only these exact keys. Other queries of the app, like its settings, are not touched.
    return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey, exact: true }))).then(() => undefined);
}

/**
 * The review of the features of an installed app: what switching on a choice of them would apply.
 * The GET writes nothing and arms no consent.
 */
export const appFeatureReviewPath = (appId: string): string => `/apps/${appId}/features/review`;

/** The key of that review without a choice, as the app page reads it. */
export const appFeatureReviewQueryKey = (appId: string): [string] => [appFeatureReviewPath(appId)];

/**
 * The refusals of that review without a choice that its readers expect: 400 (an update waits, the
 * package changed, a consent of an old format), 403 (the viewer may not install apps) and 503 (the
 * app cannot be reached). They are asked once and stay out of the system-log bar. The app page and
 * the activation wizard read this one key, and react-query keeps the options of the read that
 * fetched last, so both declare the same list.
 */
export const FEATURE_REVIEW_QUIET_STATUSES: ReadonlyArray<number> = [400, 403, 503];

/**
 * Drops the reviews of a choice of features of an app, after an activation ran. The review without
 * a choice stays: it is loaded again by `refreshAppQueries`.
 */
export function forgetFeatureReviewChoices(appId: string): void {
    queryClient.removeQueries({ queryKey: appFeatureReviewQueryKey(appId), predicate: (query) => query.queryKey.length > 1 });
}
