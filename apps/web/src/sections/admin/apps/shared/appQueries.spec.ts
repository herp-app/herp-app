import type { QueryKey } from "@tanstack/react-query";
import type { IApp } from "herp-types";
import { afterEach, describe, expect, it } from "vitest";
import { queryClient } from "../../../../utils/queryClient";
import {
    APP_HEALTH_POLL_INTERVAL, APP_MARKETPLACE_QUERY_KEY, APP_UPDATES_QUERY_KEY, appContainerQueryKey, appHealthPollInterval,
    appDocsQueryKey, appHealthQueryKey, appInstallReviewQueryKey, appQueryKey, appShouldComeUp, portsQueryKey, refreshAppQueries,
} from "./appQueries";

/**
 * @file Spec of the shared app query keys and of `refreshAppQueries`. When the server says the
 * state of an app changed, the app's page, its health, its container state, its ports, its docs
 * (an update brings the docs of the new version), the list of pending updates and the marketplace (which marks installed apps) are loaded again. Its settings, the update check and both reviews are
 * left alone: a review GET stores what the operator saw, and a settings form would lose what was typed. The
 * health poll rule polls only on request, and only until the app is online or the time is over.
 * The poll is only asked for an app that should come up: installed, and for a managed app with a
 * running container.
 */

const APP_ID = "App.6af985b88aca89115f880039";
const OTHER_ID = "App.6af985b8aeaee353b9257e5b";

const seed = (key: QueryKey) => queryClient.setQueryData(key, { seeded: true });
const invalidated = (key: QueryKey) => queryClient.getQueryState(key)?.isInvalidated === true;

afterEach(() => {
    queryClient.clear();
});

describe("refreshAppQueries", () => {
    it("invalidates the app, its health, container, ports, docs, the pending updates and the marketplace", async () => {
        const refreshed = [appQueryKey(APP_ID), appHealthQueryKey(APP_ID), appContainerQueryKey(APP_ID), portsQueryKey(APP_ID), appDocsQueryKey(APP_ID), APP_UPDATES_QUERY_KEY, APP_MARKETPLACE_QUERY_KEY];
        refreshed.forEach(seed);

        await refreshAppQueries(APP_ID);

        expect(refreshed.filter((key) => !invalidated(key))).toEqual([]);
    });

    it("leaves settings, update check, reviews and other apps alone", async () => {
        const kept: Array<QueryKey> = [
            [`/apps/${APP_ID}/settings`],
            [`/apps/${APP_ID}/update`],
            [`/apps/${APP_ID}/update/review`],
            appInstallReviewQueryKey(APP_ID),
            appQueryKey(OTHER_ID),
            appHealthQueryKey(OTHER_ID),
        ];
        kept.forEach(seed);

        await refreshAppQueries(APP_ID);

        expect(kept.filter((key) => invalidated(key))).toEqual([]);
    });
});

describe("appHealthPollInterval", () => {
    const now = 1_000_000;

    it("never polls without a poll deadline", () => {
        expect(appHealthPollInterval(undefined, undefined, now)).toBe(false);
        expect(appHealthPollInterval({ online: false }, undefined, now)).toBe(false);
    });

    it("polls while the app is not online and the deadline is ahead", () => {
        expect(appHealthPollInterval(undefined, now + 10_000, now)).toBe(APP_HEALTH_POLL_INTERVAL);
        expect(appHealthPollInterval({ online: false }, now + 10_000, now)).toBe(APP_HEALTH_POLL_INTERVAL);
    });

    it("stops once the app is online or the deadline passed", () => {
        expect(appHealthPollInterval({ online: true }, now + 10_000, now)).toBe(false);
        expect(appHealthPollInterval({ online: false }, now - 1, now)).toBe(false);
    });
});

describe("appShouldComeUp", () => {
    it("is true for an installed app whose container runs, and for an installed external app", () => {
        expect(appShouldComeUp({ installed: true, managed: true, containerStatus: "running" } as IApp)).toBe(true);
        expect(appShouldComeUp({ installed: true, managed: false } as IApp)).toBe(true);
    });

    it("is false for an app that is not installed or whose container does not run", () => {
        expect(appShouldComeUp(undefined)).toBe(false);
        expect(appShouldComeUp({ installed: false, managed: false } as IApp)).toBe(false);
        expect(appShouldComeUp({ installed: true, managed: true, containerStatus: "exited" } as IApp)).toBe(false);
        expect(appShouldComeUp({ installed: true, managed: true } as IApp)).toBe(false);
    });
});
