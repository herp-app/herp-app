/**
 * @file The herp Cloud wire protocol: what a herp core and the cloud say to each other.
 *
 * Shared by the core (Cloud Connect, `apps/api/src/system/cloud/`), the relay and cloud-api (the
 * herp-cloud repo, linked with `link:`) and the central apps (herp-ee). Deliberately import-free:
 * `link:` installs none of this package's dependencies, and the console bundles it for the browser,
 * so this folder holds types, constants and pure functions only, and no Node API.
 *
 * Paying customers are `account`s here. A herp tenant is one opaque request header that the cloud
 * passes on unread, and appears nowhere else (plan §2).
 */

/**
 * The protocol generation a core speaks, sent with the claim and on every tunnel handshake. The relay
 * serves a range and refuses others with `protocol-unsupported`. Additive changes (an optional field,
 * a new event, a new error code) keep the number, because every party ignores what it does not know;
 * only a change an older peer would misread raises it.
 */
export const CLOUD_PROTOCOL_VERSION = 1;

/** Limits of the envelope transport (plan §10.3, stage 1). The relay and the core both enforce them. */
export const CLOUD_TUNNEL_LIMITS = {
    /**
     * Body bytes, request and response alike; for the JSON form on HTTP, the decoded bytes. A request
     * above it is refused with `payload-too-large`; for an answer above it the core sends
     * `response-too-large`, because the request has already run.
     */
    maxBodyBytes: 1024 * 1024,
    /** Bytes of `path` plus `query`. */
    maxTargetBytes: 8 * 1024,
    /** Bytes of all header names and values: Node's own `maxHeaderSize`, which `inject` never applies. */
    maxHeaderBytes: 16 * 1024,
    /** Until the relay answers `instance-timeout`; the core gives up its inject at the same mark. */
    requestTimeoutMs: 30_000,
    /** Envelopes open per instance at once; the next one is refused with `instance-busy`. */
    maxInFlight: 32,
    /**
     * One packet's JSON part. Bodies travel as binary attachments, so a JSON part holds only the id,
     * method, target, headers and attachment placeholders: at most 2 × (maxTargetBytes +
     * maxHeaderBytes) + 4 KiB = 52 KiB, even when every character needs escaping (a WHATWG target
     * needs none, and escaping at most doubles a valid header value). The core never sends more, and
     * the relay closes a tunnel that does.
     */
    maxJsonPartBytes: 64 * 1024,
    /**
     * One socket.io frame: a JSON part or one body attachment, sized for a full body plus a JSON part.
     * The relay passes it as `maxHttpBufferSize`: socket.io's default of 1e6 bytes is below a 1 MiB
     * body, and an oversized frame closes the whole tunnel instead of failing one request.
     */
    maxFrameBytes: 1024 * 1024 + 64 * 1024,
} as const;

/**
 * Token buckets over the bytes a core sends on its tunnel: answers, their JSON parts and heartbeats.
 * The relay meters what arrives with `relayInbound` and closes a tunnel that runs it dry
 * (`rate-limited`, 30 s), which takes the instance offline for every consumer at once. The core
 * meters what it sends with the smaller `coreOutbound` and answers `instance-busy` once that is
 * spent, so a consumer asking for large answers in parallel is slowed down instead of cutting
 * everyone off. `coreOutbound` stays below `relayInbound` in burst and in refill, which leaves room
 * for the bytes the core does not meter exactly (JSON parts, heartbeats, socket.io's own packets).
 */
export const CLOUD_TUNNEL_BYTE_BUDGETS = {
    /** The relay's default, sized for a full window of `maxInFlight` answers at once. */
    relayInbound: { capacityBytes: 48 * 1024 * 1024, refillBytesPerSecond: 16 * 1024 * 1024 },
    /** The core's own limit, sized for at least one full answer. */
    coreOutbound: { capacityBytes: 32 * 1024 * 1024, refillBytesPerSecond: 12 * 1024 * 1024 },
} as const;

/** Liveness above socket.io's own ping (plan §12.2). */
export const CLOUD_TUNNEL_TIMING = {
    /**
     * How often the core sends `heartbeat`. The relay notes the core's drift and answers with its
     * own clock; it keeps its socket register (TTL 30 s) current on a timer of its own, not on the
     * heartbeat.
     */
    heartbeatIntervalMs: 15_000,
    /** A heartbeat unanswered this long counts as a dead tunnel, and the core reconnects. */
    heartbeatTimeoutMs: 10_000,
} as const;

/**
 * The `Host` of every request the tunnel injects, with an explicit port. Fixed, so that a signature
 * computed outside the instance (a central app's App-Key request, plan §8.5) signs the same `host`
 * line fastify-api-key rebuilds from the injected request. herp-connect signs `host: <host>:<port>`,
 * so a cloud transport configured with host `https://tunnel.herp-cloud.invalid` and port 443 signs
 * this exact line without a change to its signer; a WHATWG URL keeps the port for `http`, and inject
 * passes the header verbatim. Code that compares an `https` URL with it (the relay's `Location`
 * rewrite) compares hostnames, because `https` drops the default port from `URL.host`.
 *
 * `.invalid` (RFC 2606) never resolves, so an app behind `/apps/<app>/api` that receives it as `Host`
 * cannot mistake it for a reachable address.
 */
export const CLOUD_TUNNEL_HOST = 'tunnel.herp-cloud.invalid:443';

/** cloud-api routes a core calls. Frozen per protocol generation, because fielded cores keep calling them. */
export const CLOUD_API_ROUTES = {
    /** POST `ICloudClaimRequest`, answered with `ICloudClaimResponse`. */
    claim: '/v1/instances/claim',
    /** DELETE: the operator disconnects the instance in the System Manager. */
    instance: '/v1/instances/me',
    /**
     * GET with `ICloudUsageReport` as query, answered with `ICloudEntitlementGrant`. The core omits
     * the report when it cannot count; cloud-api then keeps the last value it stored.
     */
    entitlements: '/v1/instances/me/entitlements',
} as const;

/** Relay endpoints. */
export const CLOUD_RELAY_ROUTES = {
    socketPath: '/socket.io',
    namespace: '/relay',
    /**
     * POST `CloudEnvelopePost`: 200 with `CloudEnvelopeAnswer`, whatever status the instance answered,
     * or an `ICloudErrorBody` when the relay could not deliver. Cluster-internal, service token.
     */
    envelope: '/internal/instances/:instanceId/envelope',
} as const;
