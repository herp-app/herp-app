import Axios from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messageOf } from "../../src/sections/admin/apps/shared/appErrors";
import type { QuietRequestConfig } from "../../src/utils/quietStatuses";
import { isQuietError } from "../../src/utils/quietStatuses";
import { deferred, featuresOfUrl, mockAppApi, refuse, respond, reviewRoute } from "./appApiMock";
import { INVOICING, LEDGER, TRACKING, busyLine, deliveryRefusal, depotAnswers } from "./appReviewFixtures";

/**
 * @file Spec of the app api mock: it reads the choice of a url like the api does, records every
 * request, answers by method and path, keeps a deferred answer pending, carries the request's
 * quiet statuses into a refusal, cancels a request whose signal aborts, and answers a review by
 * its choice from a table.
 */

/** A request that declares a refusal quiet, as a review read does. */
const QUIET_400: QuietRequestConfig = { quietStatuses: [400] };

afterEach(() => {
    vi.restoreAllMocks();
});

describe("featuresOfUrl", () => {
    it("reads the choice of a review url like the api", () => {
        expect(featuresOfUrl("/api/apps/install/X")).toBeUndefined();
        expect(featuresOfUrl("/api/apps/install/X?features=")).toEqual([]);
        expect(featuresOfUrl("/api/apps/install/X?features=a&features=b")).toEqual(["a", "b"]);
        expect(featuresOfUrl(`/api/apps/install/X?features=${INVOICING.replace(".", "%2E")}`)).toEqual([INVOICING]);
    });
});

describe("mockAppApi", () => {
    it("records method, path, choice and body, and answers by path", async () => {
        const api = mockAppApi({
            get: { "/apps/install/X": () => respond({ review: true }) },
            post: { "/apps/install/X": () => respond({ installed: true }) },
        });

        const review = await Axios.get("/api/apps/install/X?features=a&features=b", QUIET_400);
        const install = await Axios.post("/api/apps/install/X", { features: ["a"] });
        const other = await Axios.get("/api/apps/other");

        expect([review.data, install.data, other.data]).toEqual([{ review: true }, { installed: true }, {}]);
        expect(api.requests).toEqual([
            { method: "get", path: "/apps/install/X", features: ["a", "b"], quietStatuses: [400], aborted: false },
            { method: "post", path: "/apps/install/X", body: { features: ["a"] }, aborted: false },
            { method: "get", path: "/apps/other", aborted: false },
        ]);
        expect(api.to("get", "/apps/install/X")).toHaveLength(1);
    });

    it("keeps a deferred answer pending until it is resolved", async () => {
        const answer = deferred<ReturnType<typeof respond>>();
        mockAppApi({ get: { "/apps/install/X": () => answer.promise } });
        let settled = false;

        const request = Axios.get("/api/apps/install/X").then((response) => {
            settled = true;
            return response.data;
        });
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(settled).toBe(false);

        answer.resolve(respond({ late: true }));
        expect(await request).toEqual({ late: true });
    });

    it("refuse() surfaces through messageOf as the delivery message, quiet when the request said so", async () => {
        const message = deliveryRefusal(["a line", busyLine("Safety net")]);
        mockAppApi({ get: { "/apps/install/X": () => { throw refuse(message); } } });

        const error: unknown = await Axios.get("/api/apps/install/X", QUIET_400).catch((failure: unknown) => failure);

        expect(messageOf(error, "fallback")).toBe(message);
        expect(Axios.isAxiosError(error) && error.response?.status).toBe(400);
        expect(Axios.isAxiosError(error) && error.response?.data).toEqual({ message, readableOnUi: false });
        expect(isQuietError(error)).toBe(true);
    });

    it("refuses with another status when asked", async () => {
        mockAppApi({ get: { "/apps/X/features/review": () => { throw refuse("No right", 403); } } });

        const error: unknown = await Axios.get("/api/apps/X/features/review").catch((failure: unknown) => failure);

        expect(Axios.isAxiosError(error) && error.response?.status).toBe(403);
        expect(isQuietError(error)).toBe(false);
    });

    it("cancels a request whose signal aborts, and marks it aborted", async () => {
        const never = deferred<ReturnType<typeof respond>>();
        const api = mockAppApi({ get: { "/apps/install/X": () => never.promise } });
        const controller = new AbortController();

        const request = Axios.get("/api/apps/install/X", { signal: controller.signal }).catch((failure: unknown) => failure);
        controller.abort();

        expect(Axios.isCancel(await request)).toBe(true);
        expect(api.requests[0]?.aborted).toBe(true);
    });
});

describe("reviewRoute", () => {
    it("answers a review by its choice from a table, a refusal as a 400", async () => {
        mockAppApi({ get: { "/apps/install/X": reviewRoute(depotAnswers) } });

        const none = await Axios.get("/api/apps/install/X");
        const chosen = await Axios.get(`/api/apps/install/X?features=${TRACKING}&features=${INVOICING}`);
        const unknown: unknown = await Axios.get(`/api/apps/install/X?features=${LEDGER}`).catch((failure: unknown) => failure);

        expect(none.data).toBe(depotAnswers.find((answer) => answer.choice === undefined)?.review);
        expect(chosen.data).toBe(depotAnswers.find((answer) => answer.choice?.length === 2)?.review);
        expect(unknown).toBeInstanceOf(Error);
        expect(messageOf(unknown, "")).toContain(LEDGER);
    });
});
