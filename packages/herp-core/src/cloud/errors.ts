/**
 * @file The error codes of herp Cloud with their HTTP status, and the body of every refusal. Core,
 * relay, cloud-api and the console share them.
 */

/**
 * Every refusal of the cloud side, and of the core's tunnel, with its HTTP status. The body is an
 * `ICloudErrorBody`; on the socket the code travels in an `ICloudSocketNotice`. Clients branch on
 * `code`, never on `message`, and treat a code they do not know by its status: new codes are additive.
 *
 * Retrying follows the status. Every 503 means the request never reached the instance, so it is safe
 * to send again after `Retry-After`. A 502 or 504 means the instance may have run the request (after
 * `response-too-large` it did): send again only what is idempotent.
 */
export const CLOUD_ERROR_STATUS = {
    /** Malformed envelope: unknown method, a body that is not bytes, a target not in WHATWG form, a limit exceeded. */
    'envelope-invalid': 400,
    /** A request a cloud service refuses outside the envelope: an unknown or missing field, a wrong type, plain HTTP. */
    'request-invalid': 400,
    /** A claim with an unknown, expired or used pairing code. */
    'pairing-code-invalid': 400,
    /** A console login with an unknown, expired or used link, or a wrong code. */
    'login-invalid': 400,
    /** An invitation link that is unknown, expired, withdrawn or already used. */
    'invitation-invalid': 400,
    /** Relay pre-check: no `Bearer <keyId>.<secret>` (`parseCloudBearer`), or none matching a registered api client. */
    'bearer-invalid': 401,
    /** An instance token with a bad signature, type, audience or key id. */
    'token-invalid': 401,
    /**
     * An instance token whose time claims fail: `exp` passed, `nbf` or `iat` ahead, or `iat` older
     * than the token's lifetime. Usually a drifting clock on the instance.
     */
    'token-expired': 401,
    /** A console session token that is missing, expired, revoked or not valid. The console logs in again. */
    'session-invalid': 401,
    /** The instance's entitlement lacks the feature (`relay` for the public API). */
    'subscription-required': 402,
    /**
     * Valid credentials that are not allowed here: a service token without the route's scope, a hop
     * header without the peer scope, or a user token on a route only the instance itself may call.
     */
    'forbidden': 403,
    /** The kill switch: the instance is revoked. */
    'instance-revoked': 403,
    /** No such route on a cloud service. */
    'not-found': 404,
    /** No instance under this slug or id. */
    'instance-unknown': 404,
    /** The tunnel's path allowlist refused the path; a 404, so the allowlist reveals no route. */
    'path-not-allowed': 404,
    /**
     * A claim for an instance id that is still paired with another key, or that belongs to another
     * account. A disconnected instance of the same account takes the new key: re-pairing keeps the
     * instance id and the slug.
     */
    'instance-already-paired': 409,
    /**
     * A console change that the current state does not allow: the last owner of an account, a member
     * invited again, an api key registered twice, too many accounts.
     */
    'conflict': 409,
    /**
     * A request body above the limit (`CLOUD_TUNNEL_LIMITS.maxBodyBytes` for an envelope); the request
     * did not run. An answer above it is `response-too-large`.
     */
    'payload-too-large': 413,
    /** A protocol generation outside the range the relay serves. */
    'protocol-unsupported': 426,
    /** `relay.requestsPerDay` is used up; `Retry-After` names the next UTC midnight. */
    'quota-exceeded': 429,
    /** An api client's `rateLimit` or the relay's abuse limit; `Retry-After` is set. */
    'rate-limited': 429,
    /** A cloud service failed unexpectedly. */
    'internal-error': 500,
    /** The instance answered with something that is not an `ICloudResponse`. */
    'instance-error': 502,
    /** The tunnel dropped after the request was handed over, so whether it ran is unknown. No `Retry-After`. */
    'instance-disconnected': 502,
    /**
     * The instance ran the request, but its answer is above `CLOUD_TUNNEL_LIMITS.maxBodyBytes`, so the
     * tunnel cannot carry it back. The core sends this in place of the answer. No `Retry-After`, and a
     * request that is not idempotent must not be sent again.
     */
    'response-too-large': 502,
    /** No tunnel to the instance right now; `Retry-After` is set. */
    'instance-offline': 503,
    /** `CLOUD_TUNNEL_LIMITS.maxInFlight` envelopes are open; `Retry-After: 1`. */
    'instance-busy': 503,
    /**
     * A cloud dependency (its database) or the relay's capacity is exhausted. The request never
     * reached the instance; `Retry-After` is set.
     */
    'service-unavailable': 503,
    /** No answer within `CLOUD_TUNNEL_LIMITS.requestTimeoutMs`. */
    'instance-timeout': 504,
} as const;

export type CloudErrorCode = keyof typeof CLOUD_ERROR_STATUS;

/** The JSON body of every refusal. `Retry-After` travels as the HTTP header, not in here. */
export interface ICloudErrorBody {
    code: CloudErrorCode;
    /** English, for logs and developers; never parsed. */
    message: string;
}

export function isCloudErrorCode(value: unknown): value is CloudErrorCode {
    return typeof value === 'string' && Object.hasOwn(CLOUD_ERROR_STATUS, value);
}
