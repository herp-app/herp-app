import type { QueryObserverResult, RefetchOptions } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { MAX_JOINS, refetchSettled } from "./refetchSettled";

/**
 * @file Unit tests of `refetchSettled` with a real QueryClient and QueryObserver. The main case is
 * the form reload after "Update": a live refresh of the same record (a `content:update` event)
 * cancels the reload while it is in flight. The helper must still give back the saved data and not
 * the values from when the page was opened. Also tested: a reload without a second refetch, a reload
 * that must not join a fetch from before the save, and the bound for a refetch that is cancelled
 * again and again.
 */

type Values = { _hid: string; name: string };

const RECORD_HID = "Content__shop__customer.65f000000000000000000001";
const QUERY_KEY = [`/content/shop/customer/${RECORD_HID}`];
const OPENED: Values = { _hid: RECORD_HID, name: "value when the page was opened" };
const SAVED: Values = { _hid: RECORD_HID, name: "saved value" };

/** Lets the pending promise callbacks run, so a cancelled fetch has come back to its caller. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let client: QueryClient;
let observer: QueryObserver<Values, Error>;
let unsubscribe: () => void;
/** One answer function per call of the query function, in call order. The test answers by hand. */
let answers: Array<(values: Values) => void>;

beforeEach(() => {
    answers = [];
    client = new QueryClient();
    // The page was opened: the record is in the cache with its values from then.
    client.setQueryData(QUERY_KEY, OPENED);
    observer = new QueryObserver<Values, Error>(client, {
        queryKey: QUERY_KEY,
        queryFn: () => new Promise<Values>((resolve) => { answers.push(resolve); }),
        staleTime: Infinity,
        retry: false,
    });
    // Like a mounted useQuery. The data is fresh, so this starts no fetch.
    unsubscribe = observer.subscribe(() => undefined);
});

afterEach(() => {
    unsubscribe();
    client.clear();
});

/** The refetch of the form, like `useContentById` passes it on. */
const reload = (options?: RefetchOptions): Promise<QueryObserverResult<Values, Error>> => observer.refetch(options);

describe("refetchSettled", () => {
    it("gives back the saved data when a live refresh cancels the reload in flight", async () => {
        const settled = refetchSettled(reload);
        await vi.waitFor(() => expect(answers).toHaveLength(1));

        // The content:update event of the save arrives while the reload is in flight.
        // useLiveQueryRefresh refetches the record and so cancels the reload.
        void client.refetchQueries({ queryKey: QUERY_KEY, exact: false });
        expect(answers).toHaveLength(2);
        // The cancelled reload answers late. Its answer is dropped.
        answers[0](SAVED);
        await flush();

        // The live refresh was started after the save, so it brings the saved data.
        answers[1](SAVED);
        const result = await settled;

        expect(result.data).toEqual(SAVED);
        expect(result.isFetching).toBe(false);
        // The helper joined the running fetch and did not start a third one.
        expect(answers).toHaveLength(2);
    });

    it("fetches once and gives back the new data when nothing else refetches", async () => {
        const settled = refetchSettled(reload);
        await vi.waitFor(() => expect(answers).toHaveLength(1));
        answers[0](SAVED);
        const result = await settled;

        expect(result.data).toEqual(SAVED);
        expect(result.isFetching).toBe(false);
        expect(answers).toHaveLength(1);
    });

    it("does not join a fetch that started before the save", async () => {
        // A refetch from before the save is still running when the reload starts.
        void client.refetchQueries({ queryKey: QUERY_KEY, exact: false });
        expect(answers).toHaveLength(1);

        // The reload must cancel it and start its own fetch.
        const settled = refetchSettled(reload);
        await vi.waitFor(() => expect(answers).toHaveLength(2));
        // The old fetch answers with the values from before the save. Its answer is dropped.
        answers[0](OPENED);
        await flush();

        answers[1](SAVED);
        const result = await settled;

        expect(result.data).toEqual(SAVED);
        expect(result.isFetching).toBe(false);
    });

    it("stops after MAX_JOINS joins when every fetch is cancelled again", async () => {
        let calls = 0;
        // Each call is cancelled at once by another refetch, like a stream of content:update events.
        const cancelledEveryTime = (options?: RefetchOptions): Promise<QueryObserverResult<Values, Error>> => {
            calls++;
            const result = observer.refetch(options);
            void client.refetchQueries({ queryKey: QUERY_KEY, exact: false });
            return result;
        };

        const result = await refetchSettled(cancelledEveryTime);

        expect(calls).toBe(1 + MAX_JOINS);
        // After the bound the helper gives back the last result as it is.
        expect(result.isFetching).toBe(true);
        expect(result.data).toEqual(OPENED);
    });
});
