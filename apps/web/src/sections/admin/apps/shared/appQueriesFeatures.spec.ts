import type { QueryKey } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { queryClient } from "../../../../utils/queryClient";
import { INVOICING, TRACKING } from "../../../../../test/util/appReviewFixtures";
import { reviewQueryKey } from "./appFeatures";
import {
    appFeatureReviewPath, appFeatureReviewQueryKey, appInstallReviewQueryKey, forgetFeatureReviewChoices, refreshAppQueries,
} from "./appQueries";

/**
 * @file Spec of the query keys of the feature review of an installed app in appQueries.ts, next to
 * appQueries.spec.ts, which holds the rows of the other keys. When the state of an app
 * changes, its review without a choice is loaded again: that GET writes nothing and arms no
 * consent. Its reviews with a choice, its install and update reviews and the reviews of other apps
 * stay as they are. After an activation, the choice keys of the app are dropped, and the review
 * without a choice stays.
 */

const APP_ID = "App.6b109c26c57c6b15479b9d3b";
const OTHER_ID = "App.6b109c26c7d444eeeb952830";

/** The api route of the review (GET /api/apps/:id/features/review), below the api root. */
const FEATURE_REVIEW = `/apps/${APP_ID}/features/review`;
const OTHER_FEATURE_REVIEW = `/apps/${OTHER_ID}/features/review`;

const seed = (key: QueryKey) => queryClient.setQueryData(key, { seeded: true });
const invalidated = (key: QueryKey) => queryClient.getQueryState(key)?.isInvalidated === true;
const cached = (key: QueryKey) => queryClient.getQueryState(key) !== undefined;

afterEach(() => {
    queryClient.clear();
});

describe("the feature review keys", () => {
    it("address the review of the api route, the key without a choice is the path alone", () => {
        expect(appFeatureReviewPath(APP_ID)).toBe(FEATURE_REVIEW);
        expect(appFeatureReviewQueryKey(APP_ID)).toEqual([FEATURE_REVIEW]);
    });
});

describe("refreshAppQueries and the feature review", () => {
    it("loads the review without a choice again", async () => {
        seed([FEATURE_REVIEW]);

        await refreshAppQueries(APP_ID);

        expect(invalidated([FEATURE_REVIEW])).toBe(true);
    });

    it("leaves the reviews with a choice, the install and update reviews and other apps alone", async () => {
        const kept: Array<QueryKey> = [
            reviewQueryKey(FEATURE_REVIEW, [INVOICING]),
            reviewQueryKey(FEATURE_REVIEW, []),
            appInstallReviewQueryKey(APP_ID),
            reviewQueryKey(appInstallReviewQueryKey(APP_ID)[0], [INVOICING, TRACKING]),
            [`/apps/${APP_ID}/update/review`],
            [OTHER_FEATURE_REVIEW],
        ];
        kept.forEach(seed);

        await refreshAppQueries(APP_ID);

        expect(kept.filter((key) => invalidated(key))).toEqual([]);
    });
});

describe("forgetFeatureReviewChoices", () => {
    it("drops the choice keys of the app and keeps its review without a choice and other apps", () => {
        const choices: Array<QueryKey> = [reviewQueryKey(FEATURE_REVIEW, [INVOICING]), reviewQueryKey(FEATURE_REVIEW, []), reviewQueryKey(FEATURE_REVIEW, [INVOICING, TRACKING])];
        const kept: Array<QueryKey> = [[FEATURE_REVIEW], reviewQueryKey(OTHER_FEATURE_REVIEW, [INVOICING]), reviewQueryKey(appInstallReviewQueryKey(APP_ID)[0], [INVOICING])];
        [...choices, ...kept].forEach(seed);

        forgetFeatureReviewChoices(APP_ID);

        expect(choices.filter(cached)).toEqual([]);
        expect(kept.filter(cached)).toEqual(kept);
    });
});
