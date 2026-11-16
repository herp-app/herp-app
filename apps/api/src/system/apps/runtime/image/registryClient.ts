import Axios from "axios";
import type { AxiosResponse } from "axios";
import type { RemoteDigest } from "../ContainerRuntime.js";
import type { IImageReference } from "./imageReference.js";
import { isLoopbackHost, registryEndpoint } from "./imageReference.js";
import { errorMessage } from '../../../utils/errorMessage.js';

/**
 * @file Asking a registry what a tag points at — with one manifest HEAD, and never a manifest GET.
 *
 * Docker Hub counts manifest GETs as pulls and HEADs not at all. The daemon can answer a question of
 * this shape too (`/distribution/{name}/json`), but it resolves the tag and then GETs the manifest
 * by digest — exactly the counted request. So the core asks the registry itself, the way the
 * registry API defines it: a HEAD, a 401 challenge, an anonymous token from the service the
 * challenge names, the HEAD again. The core holds no registry login; it asks what an anonymous
 * pull could fetch, nothing more.
 *
 * Every outcome is a {@link RemoteDigest}; nothing here throws. Reasons carry error codes and HTTP
 * statuses only — never a header or a token.
 */

/**
 * What the HEAD accepts, index types first. They are not optional: without them a registry answers
 * with one platform's manifest, whose digest matches nothing the daemon recorded in `RepoDigests`.
 */
const MANIFEST_MEDIA_TYPES = [
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The same restraint for every request. A compliant registry needs no redirect, so a 3xx is an
 * answer like any other — `unknown`, which falls back to the old pull — and every status is looked
 * at here rather than thrown. Proxies set in the environment are honoured by axios.
 */
const REQUEST_LIMITS = { maxRedirects: 0, validateStatus: (): boolean => true, maxContentLength: 65_536 };

/** The OCI digest grammar, `<algorithm>:<encoded>`. */
const DIGEST = /^[a-z0-9]+(?:[+._-][a-z0-9]+)*:[a-zA-Z0-9=_-]+$/;

/** A `WWW-Authenticate` challenge: the scheme and the parameter names in lower case. */
export interface IChallenge {
    scheme: string;
    params: Record<string, string>;
}

/**
 * What a reference's tag (or digest) points at in its registry right now, asked anonymously with
 * one manifest HEAD.
 *
 * Never rejects. Whatever keeps the question from being answered — the network, a certificate this
 * process does not trust, a timeout, a redirect, a missing digest header — is `unknown`, with the
 * reason. A registry that wants a login is `denied`, as an anonymous pull would be.
 */
export async function headManifestDigest(
    reference: IImageReference,
    options: { timeoutMs?: number } = {},
): Promise<RemoteDigest> {
    const timeout = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    const endpoint = registryEndpoint(reference.registry);
    const url = `${endpoint}/v2/${reference.repository}/manifests/${reference.digest ?? reference.tag ?? "latest"}`;
    const head = (authorization?: string) => Axios.head<unknown>(url, {
        ...REQUEST_LIMITS,
        timeout,
        headers: authorization
            ? { Accept: MANIFEST_MEDIA_TYPES, Authorization: authorization }
            : { Accept: MANIFEST_MEDIA_TYPES },
    });

    try {
        let response = await head();
        if (response.status === 401) {
            const challenge = parseChallenge(headerOf(response, "www-authenticate"));
            const authorization = await authorize(challenge, endpoint, reference, timeout);
            if (typeof authorization !== "string") {
                return authorization;
            }
            response = await head(authorization);
        }
        return answerOf(response);
    } catch (error) {
        return unknown(reasonOf(error, timeout));
    }
}

/**
 * Read a `WWW-Authenticate` challenge.
 *
 * The scheme is the first token; the parameters are `name=value` pairs whose value is either a bare
 * token or a quoted string — which may hold commas (`scope="repository:a/b:pull,push"`) and
 * backslash escapes. `undefined` when the header names no scheme at all.
 */
export function parseChallenge(header: string | undefined): IChallenge | undefined {
    const match = /^\s*([\w!#$%&'*+.^`|~-]+)(?:\s+([\s\S]*))?$/.exec(header ?? "");
    if (!match) {
        return undefined;
    }

    const params: Record<string, string> = {};
    const rest = match[2] ?? "";
    // Sticky: each pair has to start where the previous one ended, so garbage ends the list.
    const pair = /[\s,]*([\w!#$%&'*+.^`|~-]+)\s*=\s*(?:"((?:[^"\\]|\\[\s\S])*)"|([^\s,"]*))/y;
    for (let found = pair.exec(rest); found; found = pair.exec(rest)) {
        params[found[1].toLowerCase()] = found[2] !== undefined ? found[2].replace(/\\([\s\S])/g, "$1") : found[3];
    }
    return { scheme: match[1].toLowerCase(), params };
}

/**
 * Whether a token service may be asked at all.
 *
 * An https realm always may. A plain-http one only when the registry itself is plain http and the
 * realm is on this machine: the api never sends a clear-text request off this host on a registry's
 * say-so, and an https registry can never talk the token request down to http.
 */
export function acceptableRealm(endpoint: string, realm: string): boolean {
    let url: URL;
    try {
        url = new URL(realm);
    } catch {
        return false;
    }
    if (url.protocol === "https:") {
        return true;
    }
    return url.protocol === "http:" && endpoint.startsWith("http:") && isLoopbackHost(url.host);
}

/**
 * Answer the registry's challenge: the Authorization header to repeat the HEAD with, or the outcome
 * itself when the challenge already decides it.
 */
async function authorize(
    challenge: IChallenge | undefined,
    endpoint: string,
    reference: IImageReference,
    timeout: number,
): Promise<string | RemoteDigest> {
    if (!challenge) {
        return unknown("the registry asked for authentication without saying how");
    }
    // Basic wants a login, and an anonymous pull would be refused the same way.
    if (challenge.scheme === "basic") {
        return { kind: "denied", status: 401 };
    }
    if (challenge.scheme !== "bearer") {
        return unknown(`unsupported authentication "${challenge.scheme}"`);
    }

    const realm = challenge.params.realm;
    if (!realm) {
        return unknown("bearer challenge without realm");
    }
    if (!acceptableRealm(endpoint, realm)) {
        return unknown("the registry names a token service without https");
    }

    const params: Record<string, string> = {};
    if (challenge.params.service) {
        params.service = challenge.params.service;
    }
    params.scope = challenge.params.scope ?? `repository:${reference.repository}:pull`;

    const response = await Axios.get<unknown>(realm, { ...REQUEST_LIMITS, timeout, params });

    if (response.status === 200) {
        const token = tokenOf(response.data);
        return token ? `Bearer ${token}` : unknown("the token service sent no token");
    }
    if (response.status === 401 || response.status === 403) {
        return { kind: "denied", status: response.status };
    }
    if (response.status === 429) {
        return { kind: "rateLimited" };
    }
    return unknown(`the token service answered HTTP ${response.status}`);
}

/** What the final HEAD says. */
function answerOf(response: AxiosResponse<unknown>): RemoteDigest {
    const { status } = response;
    if (status >= 200 && status < 300) {
        const digest = headerOf(response, "docker-content-digest")?.trim();
        if (!digest || !DIGEST.test(digest)) {
            return unknown("the registry sent no Docker-Content-Digest");
        }
        // Docker Hub sends its allowance as e.g. `95;w=21600` — pulls left in a 6 h window.
        const remaining = /^\s*(\d+)/.exec(headerOf(response, "ratelimit-remaining") ?? "");
        return remaining ? { kind: "found", digest, remaining: Number(remaining[1]) } : { kind: "found", digest };
    }
    if (status === 404) {
        return { kind: "notFound" };
    }
    if (status === 401 || status === 403) {
        return { kind: "denied", status };
    }
    if (status === 429) {
        return { kind: "rateLimited" };
    }
    return unknown(`HTTP ${status}`);
}

/** A token service's answer carries the token as `token`, or as OAuth's `access_token`. */
function tokenOf(data: unknown): string | undefined {
    if (!data || typeof data !== "object") {
        return undefined;
    }
    const { token, access_token: accessToken } = data as { token?: unknown; access_token?: unknown };
    for (const candidate of [token, accessToken]) {
        if (typeof candidate === "string" && candidate) {
            return candidate;
        }
    }
    return undefined;
}

/** One response header as a string — read through `unknown`, since axios types its headers loosely. */
function headerOf(response: AxiosResponse<unknown>, name: string): string | undefined {
    const value: unknown = response.headers[name];
    if (typeof value === "string") {
        return value;
    }
    if (Array.isArray(value)) {
        const parts: Array<unknown> = value;
        return parts.filter((part): part is string => typeof part === "string").join(", ");
    }
    return undefined;
}

/** Why a request got no answer — an error code where there is one, never a header or a token. */
function reasonOf(error: unknown, timeout: number): string {
    const code = Axios.isAxiosError<unknown, unknown>(error) ? error.code : undefined;
    if (code === "ECONNABORTED" || code === "ETIMEDOUT") {
        return `timed out after ${timeout / 1000} s`;
    }
    if (code && /CERT|SELF_SIGNED|TLS|UNABLE_TO_VERIFY|ISSUER/.test(code)) {
        return `${code} — the api does not trust this registry's certificate; NODE_EXTRA_CA_CERTS adds a private CA`;
    }
    return code ?? (errorMessage(error));
}

function unknown(reason: string): RemoteDigest {
    return { kind: "unknown", reason };
}
