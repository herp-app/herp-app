import { generateKeyPairSync } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import * as Http from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { CLOUD_API_ROUTES, CLOUD_ERROR_STATUS, CLOUD_JWT_ALGORITHM, CLOUD_TOKEN_TYPES, isCloudInstanceId } from 'herp-types/cloud';
import type {
    CloudErrorCode,
    CloudPublicJwk,
    ICloudClaimResponse,
    ICloudEntitlementClaims,
    ICloudErrorBody,
    ICloudFeatures,
    ICloudInstanceTokenClaims,
} from 'herp-types/cloud';
import type { ICloudAnchor } from '../src/system/cloud/cloudAnchor.js';
import { cloudJwkThumbprint, cloudPublicJwkOf } from '../src/system/cloud/cloudKeys.js';
import { decodeJwt } from './cloudContract.js';

/**
 * @file A stub of herp Cloud's cloud-api for the core's specs: the three routes of
 * `CLOUD_API_ROUTES` on a real HTTP port, answering what the spec chose and recording what the core
 * sent.
 *
 * It enforces nothing. It verifies no token, keeps no pairing codes, instances or spent token ids,
 * and limits no rate: whatever arrives gets the next answer the spec scripted (`answerNext`), the
 * answer it set for good (`answerAlways`), or else the route's fixture: the pairing in `pairing`, a
 * grant for the instance the token names with `features`, or a 204 for the disconnect. A spec that
 * needs a refusal (`pairing-code-invalid`, `token-expired`, `instance-unknown`, `rate-limited` with
 * `Retry-After`, ...) scripts it, and checks what the core sent against the public contract with
 * `cloudContract.ts`. Every answer carries the stub's clock as `Date`, which the core takes over.
 */

/** Signs entitlement tokens as `ICloudEntitlementClaims` describes them, with a key a spec puts into its anchor. */
export class TestEntitlementSigner {
    readonly privateKey: KeyObject;
    readonly publicJwk: CloudPublicJwk;
    readonly kid: string;

    constructor() {
        this.privateKey = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
        this.publicJwk = cloudPublicJwkOf(this.privateKey);
        this.kid = cloudJwkThumbprint(this.publicJwk);
    }

    /** The anchor's `keys` entry of this key. */
    get keys(): Record<string, CloudPublicJwk> {
        return { [this.kid]: this.publicJwk };
    }

    /**
     * An entitlement token. `header` overrides the protected header (another `typ` or `kid`), and
     * `claims` may carry anything, for the refusal cases.
     */
    sign(claims: ICloudEntitlementClaims | Record<string, unknown>, header: { typ?: string; kid?: string } = {}): string {
        return jwt.sign(claims, this.privateKey, {
            algorithm: CLOUD_JWT_ALGORITHM,
            header: { alg: CLOUD_JWT_ALGORITHM, typ: header.typ ?? CLOUD_TOKEN_TYPES.entitlement, kid: header.kid ?? this.kid },
        });
    }
}

/** The routes a core calls, for scripted answers and the request log. */
export type StubCloudRoute = 'claim' | 'entitlements' | 'disconnect';

/** An answer a spec chooses in place of the route's fixture. */
export interface IStubCloudAnswer {
    /** The HTTP status; with `code` it defaults to the code's own (`CLOUD_ERROR_STATUS`). */
    status?: number;
    /** A refusal: the body is an `ICloudErrorBody` with this code. */
    code?: CloudErrorCode;
    message?: string;
    retryAfterSeconds?: number;
    /** A raw JSON body in place of the fixture, for answers that are no answer. */
    body?: unknown;
}

/** One request the stub received, and what it answered. */
export interface IStubCloudRequest {
    route: StubCloudRoute | 'other';
    method: string;
    url: string;
    headers: Http.IncomingHttpHeaders;
    /** The JSON body as sent, or its text when it is no JSON. */
    body?: unknown;
    /** The Bearer token as sent. */
    token?: string;
    /** The token's claims, decoded without any check. */
    claims?: Partial<ICloudInstanceTokenClaims> & Record<string, unknown>;
    status?: number;
    code?: CloudErrorCode;
}

export interface IStubCloudApiOptions {
    /** The stub's clock in milliseconds before `clockOffsetMs`; the real clock when not given. */
    now?: () => number;
    /** The lifetime of a fixture grant (default seven days). */
    entitlementTtlSeconds?: number;
}

type AnswerHook = (request: IStubCloudRequest) => Promise<void> | void;

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;
const BEARER = /^bearer (.+)$/i;

function routeOf(method: string, path: string): IStubCloudRequest['route'] {
    if (method === 'POST' && path === CLOUD_API_ROUTES.claim) {
        return 'claim';
    }
    if (method === 'GET' && path === CLOUD_API_ROUTES.entitlements) {
        return 'entitlements';
    }
    if (method === 'DELETE' && path === CLOUD_API_ROUTES.instance) {
        return 'disconnect';
    }
    return 'other';
}

function readBody(text: string): unknown {
    if (text === '') {
        return undefined;
    }
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

export class StubCloudApi {
    readonly signer = new TestEntitlementSigner();
    /** The stub's clock offset from `now`, to put the cloud ahead (positive) or behind. */
    clockOffsetMs = 0;
    /** The claim's fixture answer. */
    pairing: ICloudClaimResponse = { slug: 'his-print', accountId: 'acct_his', accountName: 'HIS Print & Service' };
    /** The features of a fixture grant. */
    features: ICloudFeatures = { relay: true, seats: 25 };
    readonly requests: Array<IStubCloudRequest> = [];

    private readonly _server: Http.Server;
    private readonly _now: () => number;
    private readonly _ttlSeconds: number;
    private readonly _next: Record<StubCloudRoute, Array<IStubCloudAnswer>> = { claim: [], entitlements: [], disconnect: [] };
    private readonly _always: Partial<Record<StubCloudRoute, IStubCloudAnswer>> = {};
    private readonly _hooks: Partial<Record<StubCloudRoute, AnswerHook>> = {};
    private _url = '';

    private constructor(options: IStubCloudApiOptions) {
        this._now = options.now ?? Date.now;
        this._ttlSeconds = options.entitlementTtlSeconds ?? SEVEN_DAYS_SECONDS;
        this._server = Http.createServer((request, response) => {
            const chunks: Array<Buffer> = [];
            request.on('data', (chunk: Buffer) => chunks.push(chunk));
            request.on('end', () => {
                void this._answer(request, Buffer.concat(chunks).toString('utf8'), response);
            });
        });
    }

    /** Starts a stub cloud-api on a free port of 127.0.0.1. */
    static async start(options: IStubCloudApiOptions = {}): Promise<StubCloudApi> {
        const stub = new StubCloudApi(options);
        await new Promise<void>((resolve) => stub._server.listen(0, '127.0.0.1', resolve));
        stub._url = `http://127.0.0.1:${(stub._server.address() as AddressInfo).port}`;
        return stub;
    }

    /** cloud-api's origin. */
    get url(): string {
        return this._url;
    }

    /** An anchor pointing at this stub, with its signing key; the relay URL is a placeholder unless given. */
    anchor(relayUrl = 'ws://127.0.0.1:9'): ICloudAnchor {
        return { name: 'development', apiUrl: this._url, relayUrl, keys: this.signer.keys };
    }

    /** The stub's clock in milliseconds. */
    now(): number {
        return this._now() + this.clockOffsetMs;
    }

    /** Sends `answer` instead of the route's own, once; several queue up. */
    answerNext(route: StubCloudRoute, answer: IStubCloudAnswer): void {
        this._next[route].push(answer);
    }

    /** Sends `answer` on the route from now on, after any queued by `answerNext`; undefined goes back to the fixture. */
    answerAlways(route: StubCloudRoute, answer: IStubCloudAnswer | undefined): void {
        if (answer === undefined) {
            delete this._always[route];
            return;
        }
        this._always[route] = answer;
    }

    /** Awaits `hook` before the route's next answers go out; undefined removes it. */
    beforeAnswering(route: StubCloudRoute, hook: AnswerHook | undefined): void {
        if (hook === undefined) {
            delete this._hooks[route];
            return;
        }
        this._hooks[route] = hook;
    }

    /** The requests to one route. */
    requestsTo(route: StubCloudRoute): Array<IStubCloudRequest> {
        return this.requests.filter((request) => request.route === route);
    }

    /** Forgets the requests, the scripted answers, the hooks, the clock offset and the fixtures, between cases. */
    reset(): void {
        this.requests.length = 0;
        this.clockOffsetMs = 0;
        this.pairing = { slug: 'his-print', accountId: 'acct_his', accountName: 'HIS Print & Service' };
        this.features = { relay: true, seats: 25 };
        for (const route of Object.keys(this._next) as Array<StubCloudRoute>) {
            this._next[route].length = 0;
            delete this._always[route];
            delete this._hooks[route];
        }
    }

    async close(): Promise<void> {
        this._server.closeAllConnections();
        await new Promise<void>((resolve) => this._server.close(() => resolve()));
    }

    private async _answer(request: Http.IncomingMessage, text: string, response: Http.ServerResponse): Promise<void> {
        const url = request.url ?? '/';
        const method = request.method ?? 'GET';
        const authorization = BEARER.exec(request.headers.authorization ?? '');
        const token = authorization ? authorization[1].trim() : undefined;
        const entry: IStubCloudRequest = {
            route: routeOf(method, url.split('?')[0]),
            method,
            url,
            headers: { ...request.headers },
            ...(text !== '' ? { body: readBody(text) } : {}),
            ...(token !== undefined ? { token } : {}),
        };
        const decoded = decodeJwt(token);
        if (decoded) {
            // Unverified on purpose: the stub records what the core sent, and the spec checks it.
            entry.claims = decoded.payload as IStubCloudRequest['claims'];
        }
        this.requests.push(entry);

        if (entry.route !== 'other') {
            await this._hooks[entry.route]?.(entry);
        }
        const scripted = entry.route === 'other' ? undefined : this._next[entry.route].shift() ?? this._always[entry.route];
        const answer = scripted ?? this._fixture(entry);
        const status = answer.status ?? (answer.code !== undefined ? CLOUD_ERROR_STATUS[answer.code] : 200);
        entry.status = status;
        response.statusCode = status;
        response.setHeader('date', new Date(this.now()).toUTCString());
        if (answer.retryAfterSeconds !== undefined) {
            response.setHeader('retry-after', String(answer.retryAfterSeconds));
        }
        let body: unknown = answer.body;
        if (answer.code !== undefined) {
            entry.code = answer.code;
            body = { code: answer.code, message: answer.message ?? `The stub answered ${answer.code}.` } satisfies ICloudErrorBody;
        }
        if (body === undefined) {
            response.end();
            return;
        }
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(body));
    }

    /** The route's answer when the spec chose none. */
    private _fixture(entry: IStubCloudRequest): IStubCloudAnswer {
        switch (entry.route) {
            case 'claim':
                return { status: 200, body: { ...this.pairing } };
            case 'entitlements': {
                const instanceId = entry.claims?.sub;
                if (!isCloudInstanceId(instanceId)) {
                    return { code: 'internal-error', message: 'The stub found no instance id in the token to grant to.' };
                }
                const issuedAt = Math.floor(this.now() / 1000);
                const token = this.signer.sign({
                    sub: instanceId,
                    accountId: this.pairing.accountId,
                    slug: this.pairing.slug,
                    features: this.features,
                    iat: issuedAt,
                    exp: issuedAt + this._ttlSeconds,
                });
                return { status: 200, body: { token } };
            }
            case 'disconnect':
                return { status: 204 };
            default:
                return { code: 'not-found', message: 'There is no such route.' };
        }
    }
}
