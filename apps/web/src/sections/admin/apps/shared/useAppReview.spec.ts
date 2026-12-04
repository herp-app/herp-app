import type { ReactNode } from "react";
import type { AxiosResponse } from "axios";
import type { QuietRequestConfig } from "../../../../utils/quietStatuses";
import { createElement } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import Axios, { AxiosHeaders } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import Config from "../../../../Config";
import { queryClient } from "../../../../utils/queryClient";
import { deferred, mockAppApi, refuse, respond, reviewRoute } from "../../../../../test/util/appApiMock";
import { CUSTOMS, CUSTOMS_LINE, DEPOT_APP_ID, INVOICING, SAFETY_APP_ID, TRACKING, deliveryRefusal, depotAnswers, depotReviewFor, reviewOf } from "../../../../../test/util/appReviewFixtures";
import { messageOf } from "./appErrors";
import useAppReview from "./useAppReview";

/**
 * @file Spec of the review read of the install, update and activation wizards and of the Features
 * card. Each choice of features is its own read, under a key with the choice in sorted order. The
 * read sends the context header and its quiet statuses. A refusal with a quiet status is asked
 * once, also when its error does not carry the request config. The last good answer stays on
 * screen while the answer of a new choice loads or is refused, and it is no current answer while
 * it is read again. A choice already answered is shown again without a request, a refused one is
 * asked again, also when the caller asks for it. A removal by the path drops every choice, a read
 * that is turned off forgets what it showed, also while the cache still holds the answer, which
 * shows again without a request when the read is turned on. The answer of another path is never
 * shown.
 */

const PATH = `/apps/install/${DEPOT_APP_ID}`;
const QUIET_400 = [400];

interface IProps {
    path: string;
    choice?: ReadonlyArray<string>;
    enabled: boolean;
}

const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children);

const mount = (props: IProps) => renderHook(
    ({ path, choice, enabled }: IProps) => useAppReview(path, choice, { enabled, quietStatuses: QUIET_400 }),
    { initialProps: props, wrapper },
);

/** The urls and configs of every GET the hook sent, in order. */
const gets = (): Array<{ url: string; config?: QuietRequestConfig }> => vi.mocked(Axios.get).mock.calls.map(([url, config]) => ({ url, config }));

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

describe("useAppReview", () => {
    it("reads no choice by the path alone, the empty choice as 'features=' and a choice sorted", async () => {
        const api = mockAppApi({ get: { [PATH]: reviewRoute(depotAnswers) } });
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        rerender({ path: PATH, choice: [], enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        rerender({ path: PATH, choice: [TRACKING, INVOICING], enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        expect(gets().map(({ url }) => url)).toEqual([
            `${Config.backend_uri}${PATH}`,
            `${Config.backend_uri}${PATH}?features=`,
            `${Config.backend_uri}${PATH}?features=${INVOICING}&features=${TRACKING}`,
        ]);
        expect(api.requests.map(({ features }) => features)).toEqual([undefined, [], [INVOICING, TRACKING]]);
        expect(result.current.shown).toEqual(depotReviewFor([INVOICING, TRACKING]));
        // Like every config read: the context header, and the refusals the caller expects.
        for (const { config } of gets()) {
            expect(Object.keys(config?.headers ?? {})).toEqual(["HerpContextId"]);
            expect(config?.quietStatuses).toEqual(QUIET_400);
        }
    });

    it("keeps the last answer on screen while the answer of a new choice loads", async () => {
        const invoicing = deferred<AxiosResponse<unknown>>();
        const depot = reviewRoute(depotAnswers);
        mockAppApi({ get: { [PATH]: (request) => (request.features?.length ? invoicing.promise : depot(request)) } });
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));
        expect(result.current.loading).toBe(false);

        rerender({ path: PATH, choice: [INVOICING], enabled: true });

        await waitFor(() => expect(gets()).toHaveLength(2));
        expect(result.current.shown).toEqual(depotReviewFor(undefined));
        expect(result.current.current).toBe(false);
        expect(result.current.loading).toBe(true);
        expect(result.current.error).toBeUndefined();

        invoicing.resolve(respond(depotReviewFor([INVOICING])));

        await waitFor(() => expect(result.current.current).toBe(true));
        expect(result.current.shown).toEqual(depotReviewFor([INVOICING]));
        expect(result.current.loading).toBe(false);
    });

    it("asks a refused choice once, keeps the last answer and has no current answer", async () => {
        const api = mockAppApi({ get: { [PATH]: reviewRoute(depotAnswers) } });
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        rerender({ path: PATH, choice: [CUSTOMS], enabled: true });

        // Without the quiet 400 the read would be tried again after a second, and the error
        // would only come after the last try.
        await waitFor(() => expect(result.current.error).toBeDefined());
        expect(messageOf(result.current.error, "")).toBe(deliveryRefusal([CUSTOMS_LINE]));
        expect(api.requests.filter(({ features }) => features?.includes(CUSTOMS))).toHaveLength(1);
        expect(result.current.shown).toEqual(depotReviewFor(undefined));
        expect(result.current.current).toBe(false);
        expect(result.current.loading).toBe(false);
    });

    it("asks a refusal of a status it declared quiet once, also when the error lacks its request config", async () => {
        // A spec that rejects the GET by hand builds the error without the quiet statuses of the request.
        const bare = refuse(deliveryRefusal([CUSTOMS_LINE]));
        bare.config = { headers: new AxiosHeaders() };
        const read = vi.spyOn(Axios, "get").mockRejectedValue(bare);
        const { result } = mount({ path: PATH, enabled: true });

        await waitFor(() => expect(result.current.error).toBeDefined());
        expect(read).toHaveBeenCalledTimes(1);
        expect(messageOf(result.current.error, "")).toBe(deliveryRefusal([CUSTOMS_LINE]));
    });

    it("shows an answered choice again without a request, and asks a refused choice again", async () => {
        const api = mockAppApi({ get: { [PATH]: reviewRoute(depotAnswers) } });
        const asked = (choice: string) => api.requests.filter(({ features }) => features?.includes(choice)).length;
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));
        rerender({ path: PATH, choice: [INVOICING], enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));
        rerender({ path: PATH, choice: [CUSTOMS], enabled: true });
        await waitFor(() => expect(result.current.error).toBeDefined());

        rerender({ path: PATH, choice: [INVOICING], enabled: true });

        expect(result.current.current).toBe(true);
        expect(result.current.shown).toEqual(depotReviewFor([INVOICING]));
        expect(result.current.error).toBeUndefined();
        expect(asked(INVOICING)).toBe(1);

        rerender({ path: PATH, choice: [CUSTOMS], enabled: true });

        await waitFor(() => expect(asked(CUSTOMS)).toBe(2));
        await waitFor(() => expect(result.current.error).toBeDefined());
        expect(result.current.shown).toEqual(depotReviewFor([INVOICING]));
    });

    it("has no current answer while the shown choice is read again", async () => {
        const again = deferred<AxiosResponse<unknown>>();
        const depot = reviewRoute(depotAnswers);
        mockAppApi({ get: { [PATH]: (request) => (gets().length > 1 ? again.promise : depot(request)) } });
        const { result } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        // The app page loads the review without a choice again after a run changed the app.
        void queryClient.invalidateQueries({ queryKey: [PATH], exact: true });

        await waitFor(() => expect(result.current.loading).toBe(true));
        expect(result.current.current).toBe(false);
        expect(result.current.shown).toEqual(depotReviewFor(undefined));

        again.resolve(respond(depotReviewFor([])));

        await waitFor(() => expect(result.current.current).toBe(true));
        expect(result.current.shown).toEqual(depotReviewFor([]));
    });

    it("drops every choice with a removal by the path, and forgets the shown answer when it is turned off", async () => {
        mockAppApi({ get: { [PATH]: reviewRoute(depotAnswers) } });
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));
        rerender({ path: PATH, choice: [], enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));
        rerender({ path: PATH, choice: [INVOICING], enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));
        expect(queryClient.getQueryCache().findAll([PATH])).toHaveLength(3);

        // The wizards drop their review this way when the dialog opens or a check runs.
        queryClient.removeQueries([PATH]);

        expect(queryClient.getQueryCache().findAll([PATH])).toHaveLength(0);

        rerender({ path: PATH, choice: [INVOICING], enabled: false });

        expect(result.current.shown).toBeUndefined();
        expect(result.current.current).toBe(false);
        expect(result.current.loading).toBe(false);
        expect(result.current.error).toBeUndefined();

        // Opened again, the dialog starts without the answer of its last session.
        rerender({ path: PATH, enabled: true });

        expect(result.current.shown).toBeUndefined();
        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.current).toBe(true));
        expect(result.current.shown).toEqual(depotReviewFor(undefined));
    });

    it("forgets the shown answer when it is turned off while the cache still holds it, and shows it again without a request", async () => {
        mockAppApi({ get: { [PATH]: reviewRoute(depotAnswers) } });
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        // The install wizard turns its read off this way when the admin goes back to the first step.
        rerender({ path: PATH, enabled: false });

        expect(result.current.shown).toBeUndefined();
        expect(result.current.current).toBe(false);
        expect(result.current.loading).toBe(false);
        expect(result.current.error).toBeUndefined();

        rerender({ path: PATH, enabled: true });

        expect(result.current.current).toBe(true);
        expect(result.current.loading).toBe(false);
        expect(result.current.shown).toEqual(depotReviewFor(undefined));
        expect(gets()).toHaveLength(1);
    });

    it("asks the current choice again when the caller asks for it, and keeps the same callback", async () => {
        let refusing = true;
        const depot = reviewRoute(depotAnswers);
        const api = mockAppApi({ get: { [PATH]: (request) => {
            if (refusing) {
                throw refuse(deliveryRefusal([CUSTOMS_LINE]));
            }
            return depot(request);
        } } });
        const { result } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.error).toBeDefined());
        const askAgain = result.current.askAgain;

        // The app answers now.
        refusing = false;
        result.current.askAgain();

        await waitFor(() => expect(result.current.current).toBe(true));
        expect(api.requests).toHaveLength(2);
        expect(result.current.error).toBeUndefined();
        expect(result.current.shown).toEqual(depotReviewFor(undefined));
        expect(result.current.askAgain).toBe(askAgain);
    });

    it("never shows the answer of another path", async () => {
        const otherPath = `/apps/${SAFETY_APP_ID}/features/review`;
        const other = deferred<AxiosResponse<unknown>>();
        mockAppApi({ get: { [PATH]: reviewRoute(depotAnswers), [otherPath]: () => other.promise } });
        const { result, rerender } = mount({ path: PATH, enabled: true });
        await waitFor(() => expect(result.current.current).toBe(true));

        rerender({ path: otherPath, enabled: true });

        await waitFor(() => expect(gets()).toHaveLength(2));
        expect(result.current.shown).toBeUndefined();
        expect(result.current.loading).toBe(true);

        other.resolve(respond(reviewOf()));

        await waitFor(() => expect(result.current.current).toBe(true));
        expect(result.current.shown).toEqual(reviewOf());
    });
});
