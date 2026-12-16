import * as Http from 'node:http';
import * as Https from 'node:https';
import { CLOUD_API_ROUTES, CLOUD_PROTOCOL_VERSION, isCloudErrorCode, isCloudSlug } from 'herp-core/cloud';
import type { CloudErrorCode, ICloudClaimRequest, ICloudClaimResponse, ICloudEntitlementGrant, ICloudFingerprint } from 'herp-core/cloud';
import type { ICloudAnchor } from './cloudAnchor.js';
import type { CloudClock } from './cloudClock.js';
import { cloudPublicJwkOf } from './cloudKeys.js';
import { cloudCodeHash, mintInstanceToken } from './cloudTokens.js';
import type { ICloudInstanceSigner } from './cloudTokens.js';
import { createCloudHttpsAgent } from './cloudTls.js';

/**
 * @file The core's HTTP client for cloud-api: claims, disconnects and entitlement fetches, with
 * every failure as a `CloudApiError`.
 */

/**
 * Why a call to cloud-api failed: its refusal (`status` and, when it named one this core knows, its
 * `code`), an answer that was no answer to the call (`status` without `code`), or no answer at all
 * (neither). The message is for the log; callers branch on `code` and `status`.
 */
export class CloudApiError extends Error {
    readonly status?: number;
    readonly code?: CloudErrorCode;
    /** From the answer's `Retry-After`, in seconds. */
    readonly retryAfterSeconds?: number;

    constructor(message: string, details: { status?: number; code?: CloudErrorCode; retryAfterSeconds?: number } = {}) {
        super(message);
        this.name = 'CloudApiError';
        this.status = details.status;
        this.code = details.code;
        this.retryAfterSeconds = details.retryAfterSeconds;
    }
}

/** What the client signs with: `CloudIdentityService` in the core, a stand-in in specs. */
export interface ICloudApiIdentity {
    signer(): Promise<ICloudInstanceSigner>;
    fingerprint(): Promise<ICloudFingerprint>;
}

export interface ICloudApiClientOptions {
    anchor: Pick<ICloudAnchor, 'apiUrl'>;
    clock: CloudClock;
    identity: ICloudApiIdentity;
    /** The core version every token names, read on each call; without one nothing is sent. */
    version: () => string | undefined;
    /** How long one call may take, answer included (default 10 s). */
    timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
/** Far above any answer cloud-api gives a core; caps what a broken or hostile peer can make the core read. */
const MAX_ANSWER_BYTES = 64 * 1024;
/** Far above an entitlement token, which carries a handful of features. */
const MAX_ENTITLEMENT_TOKEN_LENGTH = 8 * 1024;
/** A cloud message is English for the log; a longer one is cut rather than carried into the status. */
const MAX_MESSAGE_LENGTH = 300;
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

interface IAnswer {
    status: number;
    headers: Http.IncomingHttpHeaders;
    body: Buffer;
}

interface ICallOptions {
    method: 'GET' | 'POST' | 'DELETE';
    /** Path and query under the anchor's `apiUrl`. */
    target: string;
    body?: ICloudClaimRequest;
    /** The claim proof's `cth`. */
    codeHash?: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(body: Buffer): unknown {
    try {
        return JSON.parse(body.toString('utf8'));
    } catch {
        return undefined;
    }
}

/** `Retry-After` as seconds: a number of seconds, or an HTTP date from now. */
function readRetryAfter(value: string | undefined): number | undefined {
    if (value === undefined) {
        return undefined;
    }
    if (/^\d+$/.test(value.trim())) {
        return Number(value.trim());
    }
    const at = Date.parse(value);
    return Number.isFinite(at) ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : undefined;
}

/** A refusal of cloud-api as an error: an `ICloudErrorBody` and `Retry-After`, as far as present. */
function refusalOf(answer: IAnswer): CloudApiError {
    const body = readJson(answer.body);
    const code = isObject(body) && isCloudErrorCode(body.code) ? body.code : undefined;
    const message = isObject(body) && typeof body.message === 'string' && body.message !== ''
        ? body.message.slice(0, MAX_MESSAGE_LENGTH)
        : `cloud-api answered ${answer.status}.`;
    const retryAfterSeconds = readRetryAfter(answer.headers['retry-after']);
    return new CloudApiError(message, {
        status: answer.status,
        ...(code !== undefined ? { code } : {}),
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    });
}

/**
 * The three calls a core makes to cloud-api (`CLOUD_API_ROUTES` in `herp-core/cloud`): the claim,
 * the entitlement refresh and the disconnect. Each carries a fresh instance token (`aud: api`),
 * minted on cloud-api's clock as far as the core knows it.
 *
 * Plain node:http(s) on dedicated agents with the TLS rules of `cloudTls.ts`: no redirect is ever
 * followed (a token must not travel on to another host), and nothing of the process-wide agent or
 * TLS settings applies. Every answer's `Date` header corrects the clock; a `token-expired` refusal
 * whose answer moved the clock is sent once more with a token minted on the corrected clock, since
 * the refused token never got far enough to be spent.
 */
class CloudApiClient {
    private readonly _apiUrl: string;
    private readonly _clock: CloudClock;
    private readonly _identity: ICloudApiIdentity;
    private readonly _version: () => string | undefined;
    private readonly _timeoutMs: number;
    private readonly _httpsAgent: Https.Agent;
    private readonly _httpAgent: Http.Agent;

    constructor(options: ICloudApiClientOptions) {
        this._apiUrl = options.anchor.apiUrl;
        this._clock = options.clock;
        this._identity = options.identity;
        this._version = options.version;
        this._timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        this._httpsAgent = createCloudHttpsAgent();
        this._httpAgent = new Http.Agent({ keepAlive: false });
    }

    /** The agent of https calls, for the spec that checks its TLS rules. */
    public get httpsAgent(): Https.Agent {
        return this._httpsAgent;
    }

    /**
     * `POST /v1/instances/claim`: pairs this instance with the account that issued `code`. The token
     * proves possession of the key in the body and carries `cth`, which binds it to this very code;
     * instance id, version and fingerprint travel in the token only. A claim whose answer was lost
     * may be sent again with the same code and key: cloud-api answers it the same.
     */
    public async claim(code: string, label: string): Promise<ICloudClaimResponse> {
        const signer = await this._identity.signer();
        const body: ICloudClaimRequest = { code, publicKey: cloudPublicJwkOf(signer.privateKey), label, protocol: CLOUD_PROTOCOL_VERSION };
        const answer = await this._call({ method: 'POST', target: CLOUD_API_ROUTES.claim, body, codeHash: cloudCodeHash(code) }, signer);
        const pairing = readJson(answer.body);
        if (!isObject(pairing)
            || typeof pairing.slug !== 'string' || !isCloudSlug(pairing.slug)
            || typeof pairing.accountId !== 'string' || pairing.accountId === ''
            || typeof pairing.accountName !== 'string') {
            throw new CloudApiError('cloud-api answered the claim with something that is not a pairing.', { status: answer.status });
        }
        return { slug: pairing.slug, accountId: pairing.accountId, accountName: pairing.accountName };
    }

    /**
     * `GET /v1/instances/me/entitlements`: the signed grant. The user count goes along only when it
     * was counted; cloud-api then keeps the last one it stored.
     */
    public async fetchEntitlement(activeUsers?: number): Promise<ICloudEntitlementGrant> {
        const query = activeUsers === undefined ? '' : `?activeUsers=${activeUsers}`;
        const answer = await this._call({ method: 'GET', target: `${CLOUD_API_ROUTES.entitlements}${query}` });
        const grant = readJson(answer.body);
        if (!isObject(grant) || typeof grant.token !== 'string' || grant.token.length > MAX_ENTITLEMENT_TOKEN_LENGTH || !COMPACT_JWS.test(grant.token)) {
            throw new CloudApiError('cloud-api answered the entitlement refresh with something that is not a grant.', { status: answer.status });
        }
        return { token: grant.token };
    }

    /** `DELETE /v1/instances/me`: the operator disconnects the instance. */
    public async disconnect(): Promise<void> {
        await this._call({ method: 'DELETE', target: CLOUD_API_ROUTES.instance });
    }

    /** Sends one call, and once more after a `token-expired` that corrected the clock; answers a 2xx or throws. */
    private async _call(options: ICallOptions, knownSigner?: ICloudInstanceSigner): Promise<IAnswer> {
        const version = this._version();
        if (!version) {
            throw new CloudApiError('This core carries no readable version, which every token to herp Cloud must name.');
        }
        const signer = knownSigner ?? await this._identity.signer();
        const fingerprint = await this._identity.fingerprint();
        const payload = options.body === undefined ? undefined : Buffer.from(JSON.stringify(options.body), 'utf8');
        for (let attempt = 1; ; attempt++) {
            const token = mintInstanceToken({
                signer,
                audience: 'api',
                issuedAt: this._clock.nowSeconds('api'),
                version,
                fingerprint,
                ...(options.codeHash !== undefined ? { codeHash: options.codeHash } : {}),
            });
            const answer = await this._send(options.method, options.target, token, payload);
            const corrected = this._clock.applyDateHeader(answer.headers.date);
            if (answer.status >= 200 && answer.status < 300) {
                return answer;
            }
            const refusal = refusalOf(answer);
            if (refusal.code === 'token-expired' && corrected && attempt === 1) {
                continue;
            }
            throw refusal;
        }
    }

    private _send(method: ICallOptions['method'], target: string, token: string, payload?: Buffer): Promise<IAnswer> {
        const url = new URL(target, this._apiUrl);
        const headers: Http.OutgoingHttpHeaders = { accept: 'application/json', authorization: `Bearer ${token}` };
        if (payload) {
            headers['content-type'] = 'application/json';
            headers['content-length'] = payload.length;
        }
        const signal = AbortSignal.timeout(this._timeoutMs);
        return new Promise<IAnswer>((resolve, reject) => {
            const unreachable = (error: NodeJS.ErrnoException): void => {
                reject(error.name === 'AbortError' || signal.aborted
                    ? new CloudApiError(`cloud-api at ${url.origin} did not answer within ${Math.round(this._timeoutMs / 1000)} seconds.`)
                    : new CloudApiError(`cloud-api at ${url.origin} cannot be reached (${error.code ?? error.message}).`));
            };
            const onResponse = (response: Http.IncomingMessage): void => {
                const chunks: Array<Buffer> = [];
                let size = 0;
                response.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > MAX_ANSWER_BYTES) {
                        request.destroy();
                        reject(new CloudApiError(`cloud-api answered more than ${MAX_ANSWER_BYTES} bytes.`, { status: response.statusCode }));
                        return;
                    }
                    chunks.push(chunk);
                });
                response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
                response.on('error', unreachable);
            };
            const request = url.protocol === 'https:'
                ? Https.request(url, { method, headers, agent: this._httpsAgent, signal }, onResponse)
                : Http.request(url, { method, headers, agent: this._httpAgent, signal }, onResponse);
            request.on('error', unreachable);
            request.end(payload);
        });
    }
}

export default CloudApiClient;
