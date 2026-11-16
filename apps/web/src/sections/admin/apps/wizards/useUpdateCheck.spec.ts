import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosError, AxiosHeaders } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { queryClient } from "../../../../utils/queryClient";
import useUpdateCheck from "./useUpdateCheck";

/**
 * @file Spec of the check step the two update wizards share. A check posts to the server, reads
 * the waiting version again and remembers that it checked. The cached review is dropped when the
 * dialog opens and with every check, because another version may wait then.
 */

const REVIEW_PATH = "/apps/App.6af985b88aca89115f880039/update/review";
const CHECK_PATH = "/apps/App.6af985b88aca89115f880039/update/check";

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const respond = (data: unknown, status = 200): AxiosResponse<unknown> => ({ data, status, statusText: "", headers: {}, config });

const posts: Array<string> = [];
let refusal: string | undefined;

beforeEach(() => {
    posts.length = 0;
    refusal = undefined;
    vi.spyOn(Axios, "post").mockImplementation((async (url: string) => {
        posts.push(url);
        if (refusal) {
            throw new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, respond({ message: refusal }, 400));
        }
        return respond({});
    }) as unknown as typeof Axios.post);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const mount = (open: boolean) => {
    const refetchPending = vi.fn<() => Promise<unknown>>(async () => undefined);
    const hook = renderHook(
        (props: { open: boolean }) => useUpdateCheck({
            open: props.open, checkPath: CHECK_PATH, reviewPath: REVIEW_PATH, refetchPending, errorFallback: "Could not fetch the image",
        }),
        { initialProps: { open } },
    );
    return { ...hook, refetchPending };
};

const cachedReview = (): unknown => queryClient.getQueryData([REVIEW_PATH]);

describe("useUpdateCheck", () => {
    it("drops the cached review when the dialog opens", () => {
        queryClient.setQueryData([REVIEW_PATH], { version: "1.1.0" });
        const { rerender } = mount(false);
        expect(cachedReview()).toBeDefined();

        rerender({ open: true });

        expect(cachedReview()).toBeUndefined();
    });

    it("posts the check, reads the waiting version again and remembers that it checked", async () => {
        const { result, refetchPending } = mount(true);
        expect(result.current.checked).toBe(false);
        queryClient.setQueryData([REVIEW_PATH], { version: "1.1.0" });

        await act(async () => { await result.current.check(); });

        expect(posts).toHaveLength(1);
        expect(posts[0]).toMatch(new RegExp(`${CHECK_PATH}$`));
        expect(refetchPending).toHaveBeenCalledTimes(1);
        expect(result.current.checked).toBe(true);
        expect(result.current.checking).toBe(false);
        expect(result.current.error).toBeUndefined();
        expect(cachedReview()).toBeUndefined();
    });

    it("keeps the reason of a check that failed and does not count it as checked", async () => {
        refusal = "The registry does not answer.";
        const { result, refetchPending } = mount(true);

        await act(async () => { await result.current.check(); });

        expect(result.current.error).toBe("The registry does not answer.");
        expect(result.current.checked).toBe(false);
        expect(result.current.checking).toBe(false);
        expect(refetchPending).not.toHaveBeenCalled();
    });

    it("forgets the reason with the next check", async () => {
        refusal = "The registry does not answer.";
        const { result } = mount(true);
        await act(async () => { await result.current.check(); });
        expect(result.current.error).toBe("The registry does not answer.");

        refusal = undefined;
        await act(async () => { await result.current.check(); });

        expect(result.current.error).toBeUndefined();
    });

    it("lets the wizard set a reason of its own and forgets everything with a reset", async () => {
        const { result } = mount(true);
        await act(async () => { await result.current.check(); });

        act(() => result.current.setError("Update failed"));
        expect(result.current.error).toBe("Update failed");

        act(() => result.current.reset());

        expect(result.current.error).toBeUndefined();
        expect(result.current.checked).toBe(false);
    });

    it("returns the same callbacks on every render", () => {
        const { result, rerender } = mount(true);
        const { check, forgetReview, reset } = result.current;

        rerender({ open: true });

        expect(result.current.check).toBe(check);
        expect(result.current.forgetReview).toBe(forgetReview);
        expect(result.current.reset).toBe(reset);
    });
});
