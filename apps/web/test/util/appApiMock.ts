import type { AxiosResponse, GenericAbortSignal, InternalAxiosRequestConfig } from "axios";
import type { QuietRequestConfig } from "../../src/utils/quietStatuses";
import Axios, { AxiosError, AxiosHeaders, CanceledError } from "axios";
import { vi } from "vitest";
import Config from "../../src/Config";
import { answerFor, type IReviewAnswer } from "./appReviewFixtures";

/**
 * @file The app api of the app admin specs, as a mock of the axios GET and POST. `mockAppApi`
 * answers by method and path, below the api root and without the query, and records every request
 * with the choice of features its url carries (read like the api reads it), its body and the quiet
 * statuses it declares. A refusal carries the config of its request, like a real one, so a review
 * that declares 400 quiet is not asked again. A request whose signal aborts is cancelled. Answers
 * are built with `respond` and `refuse`, held back with `deferred`, and a review is answered by its
 * choice from a table with `reviewRoute`. A path without a route answers an empty object.
 * The specs restore the spies in their own `afterEach` (vi.restoreAllMocks).
 */

/** The methods the mock answers. */
export type AppApiMethod = "get" | "post";

/** One request the mock received. */
export interface IAppApiRequest {
    method: AppApiMethod;
    /** The path below the api root, without the query: "/apps/install/App.…". */
    path: string;
    /** The choice of features of the url: undefined without the key, [] for "features=". */
    features?: Array<string>;
    /** The body of a POST that sends one. */
    body?: unknown;
    /** The statuses the request declares quiet. */
    quietStatuses?: Array<number>;
    /** Whether its signal aborted it before it was answered. */
    aborted: boolean;
}

/** The answer of one route. It throws a refusal (`refuse`) to fail. */
export type AppApiHandler = (request: IAppApiRequest) => AxiosResponse<unknown> | Promise<AxiosResponse<unknown>>;

/** The routes of the mock, by method and path. */
export interface IAppApiRoutes {
    get?: Readonly<Record<string, AppApiHandler>>;
    post?: Readonly<Record<string, AppApiHandler>>;
}

/** What the mock recorded. */
export interface IAppApiMock {
    /** Every request, in the order it was sent. */
    requests: Array<IAppApiRequest>;
    /** The requests of one method to one path. */
    to: (method: AppApiMethod, path: string) => Array<IAppApiRequest>;
}

/** A promise with its resolve and reject, to answer a request later. */
export interface IDeferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
}

/** The config of a request built by the mock. */
const requestConfig = (): InternalAxiosRequestConfig => ({ headers: new AxiosHeaders() });

/** A successful answer with this data. */
export function respond<T>(data: T, status = 200): AxiosResponse<T> {
    return { data, status, statusText: "", headers: {}, config: requestConfig() };
}

/** A refusal of the server: an axios error whose answer carries the message, as the api sends it. */
export function refuse(message: string, status = 400): AxiosError {
    const code = status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST;
    return new AxiosError(`Request failed with status code ${status}`, code, requestConfig(), undefined, respond({ message, readableOnUi: false }, status));
}

/** A promise that a spec settles when it wants to. */
export function deferred<T>(): IDeferred<T> {
    let resolve: (value: T) => void = () => undefined;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<T>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    return { promise, resolve, reject };
}

/**
 * The choice of features of a review url, as the api reads its query (chosenFeaturesOf):
 * undefined without the key, [] for "features=", else the named hids.
 */
export function featuresOfUrl(url: string): Array<string> | undefined {
    const query = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
    const params = new URLSearchParams(query);
    if (!params.has("features")) {
        return undefined;
    }
    return params.getAll("features").filter((feature) => feature !== "");
}

/** The path of a url below the api root, without the query. */
function pathOf(url: string): string {
    const path = url.split("?")[0] ?? url;
    return path.startsWith(Config.backend_uri) ? path.slice(Config.backend_uri.length) : path;
}

/** The answer, or a cancel when the signal aborts first. */
function untilAborted<T>(answer: Promise<T>, signal: GenericAbortSignal | undefined, onAbort: () => void): Promise<T> {
    if (!signal) {
        return answer;
    }
    return new Promise<T>((resolve, reject) => {
        const abort = () => {
            onAbort();
            reject(new CanceledError());
        };
        if (signal.aborted) {
            abort();
            return;
        }
        signal.addEventListener?.("abort", abort);
        answer.then(resolve, reject).finally(() => signal.removeEventListener?.("abort", abort));
    });
}

/**
 * Mocks the axios GET and POST of the app api with these routes. Returns the recorded requests.
 */
export function mockAppApi(routes: IAppApiRoutes): IAppApiMock {
    const requests: Array<IAppApiRequest> = [];

    const answer = async (method: AppApiMethod, url: string, body: unknown, config: QuietRequestConfig | undefined): Promise<AxiosResponse<unknown>> => {
        const features = featuresOfUrl(url);
        const request: IAppApiRequest = {
            method,
            path: pathOf(url),
            ...(features !== undefined ? { features } : {}),
            ...(body !== undefined ? { body } : {}),
            ...(config?.quietStatuses ? { quietStatuses: config.quietStatuses } : {}),
            aborted: false,
        };
        requests.push(request);
        const handler = routes[method]?.[request.path];
        // Answered on a later tick, like a request over the network.
        const reply = Promise.resolve().then(() => (handler ? handler(request) : respond({})));
        try {
            return await untilAborted(reply, config?.signal, () => {
                request.aborted = true;
            });
        } catch (error) {
            if (Axios.isAxiosError(error)) {
                // A real refusal carries the config of its request: its quiet statuses decide the retry.
                error.config = { ...config, headers: new AxiosHeaders() };
            }
            throw error;
        }
    };

    vi.spyOn(Axios, "get").mockImplementation((url: string, config?: QuietRequestConfig) => answer("get", url, undefined, config));
    vi.spyOn(Axios, "post").mockImplementation((url: string, body?: unknown, config?: QuietRequestConfig) => answer("post", url, body, config));

    return {
        requests,
        to: (method, path) => requests.filter((request) => request.method === method && request.path === path),
    };
}

/**
 * A route that answers a review by the choice of its url from a table of answers: the review, or
 * the refusal as a 400. A choice the table does not hold fails the request with a plain error that
 * names it, so a spec sees a choice it did not expect.
 */
export function reviewRoute(answers: ReadonlyArray<IReviewAnswer>): AppApiHandler {
    return ({ features }) => {
        const found = answerFor(answers, features);
        if (found?.refusal !== undefined) {
            throw refuse(found.refusal);
        }
        if (!found?.review) {
            throw new Error(`No review answer for the choice ${JSON.stringify(features ?? null)}.`);
        }
        return respond(found.review);
    };
}
