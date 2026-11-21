import type { CloudMethod } from 'herp-types/cloud';
import { contentTypeOf } from 'herp-types';
import { isGuardedType } from '../../permissions/guardedTypes.js';

/**
 * @file The tunnel's route allowlist: the data-plane routes the internet may reach through herp Cloud,
 * checked on the envelope's path before the inject and again on the route Fastify chose. Every other
 * route stays local.
 */

/** A route of the core's REST surface, by method and Fastify route pattern. */
export interface ICloudTunnelRoute {
    readonly method: CloudMethod;
    /** The pattern exactly as the route registers it (`request.routeOptions.url`). */
    readonly url: string;
}

/**
 * The only routes the herp Cloud tunnel reaches: the data plane, where a herp user works with
 * records, files, terms and comments and starts workflows, with the rights of that user.
 * Everything else answers `path-not-allowed` (404), so the internet never reaches the admin plane:
 * configuration, apps, updates, restarts, migrations, the search index, Cloud Connect itself, and
 * every route that authenticates no user (login, install, app registration).
 *
 * Positive, so a route added to the core stays local until someone decides to list it here. Matched
 * by method and pattern twice: on the envelope's path before the inject, and on the route Fastify
 * actually chose after routing, which catches every way a path could reach another handler than
 * the one listed (the static not-found page, the dev proxy, an encoding the router reads otherwise).
 *
 * The direct path of a local app API (`/apps/<app>/api/**`) is never reachable. An app whose public
 * api the operator granted is reached by its prefix instead (`/<prefix>/**`, see
 * `isCloudTunnelAppPath`); the envelope handler routes it to the app's api proxy route.
 */
export const CLOUD_TUNNEL_ROUTES: ReadonlyArray<ICloudTunnelRoute> = [
    // Who the caller is, and what it talks to.
    { method: 'GET', url: '/api/users/info' },
    { method: 'GET', url: '/api/system/version' },

    // Records. The bundle and entity are parameters; the content resolver judges each with the
    // caller's roles and the guarded-entity rules, and the guarded system entities themselves are
    // only read through the tunnel (`isCloudTunnelContentAccess`).
    { method: 'GET', url: '/api/content/:bundleName/:entityName' },
    { method: 'POST', url: '/api/content/:bundleName/:entityName' },
    { method: 'GET', url: '/api/content/:bundleName/:entityName/:id' },
    { method: 'PUT', url: '/api/content/:bundleName/:entityName/:id' },
    { method: 'DELETE', url: '/api/content/:bundleName/:entityName/:id' },
    { method: 'GET', url: '/api/content/:bundleName/:entityName/:id/schema/:fieldName' },
    { method: 'GET', url: '/api/content/:bundleName/:entityName/filter-schema' },
    { method: 'GET', url: '/api/content/:bundleName/:entityName/hids' },
    { method: 'GET', url: '/api/content/:bundleName/:entityName/bulk-schema' },
    { method: 'POST', url: '/api/content/:bundleName/:entityName/bulk' },
    { method: 'POST', url: '/api/content/search' },

    // Files.
    { method: 'POST', url: '/api/assets' },
    { method: 'GET', url: '/api/assets/:id' },
    { method: 'PUT', url: '/api/assets/:id' },
    { method: 'DELETE', url: '/api/assets/:id' },
    { method: 'GET', url: '/api/assets/:id/blob' },
    { method: 'GET', url: '/api/assets/:id/preview' },
    { method: 'PUT', url: '/api/assets/:id/preview' },
    { method: 'GET', url: '/api/assets/:id/versions/:versionId/blob' },

    // Vocabularies and their terms.
    { method: 'GET', url: '/api/vocabularies' },
    { method: 'POST', url: '/api/vocabularies' },
    { method: 'GET', url: '/api/vocabularies/:vocabulary' },
    { method: 'POST', url: '/api/vocabularies/:vocabulary/terms' },
    { method: 'PATCH', url: '/api/vocabularies/:vocabulary/terms/:key' },

    // Comments on records.
    { method: 'GET', url: '/api/comments' },
    { method: 'POST', url: '/api/comments/:parentHid' },
    { method: 'PATCH', url: '/api/comments/:id' },
    { method: 'DELETE', url: '/api/comments/:id' },

    // The history and the usages of a record, and its timeline feed.
    { method: 'GET', url: '/api/versions' },
    { method: 'GET', url: '/api/versions/:parentHid/reconstruct' },
    { method: 'GET', url: '/api/usages/:hid' },
    { method: 'GET', url: '/api/timelines/:id/feed/:parentHid' },

    // Starting a workflow through one of its external triggers (manual, menu, mobile), gated per
    // workflow and trigger key by its execute permission.
    { method: 'POST', url: '/api/workflows/:id/trigger' },
    { method: 'GET', url: '/api/workflows/:id/trigger-info' },
];

const PARAMETER = /^:[A-Za-z_][A-Za-z0-9_]*$/;

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A route pattern as a matcher of concrete paths: a parameter is one non-empty segment. */
function patternOf(url: string): RegExp {
    const segments = url.split('/').map((segment) => (PARAMETER.test(segment) ? '[^/]+' : escapeRegExp(segment)));
    return new RegExp(`^${segments.join('/')}$`);
}

const MATCHERS: ReadonlyArray<{ method: CloudMethod; pattern: RegExp }> = CLOUD_TUNNEL_ROUTES.map((route) => ({
    method: route.method,
    pattern: patternOf(route.url),
}));

/** Control characters, which no segment of a data route holds once decoded. */
const CONTROL_CHARACTER = /[\x00-\x1F\x7F]/;

/**
 * Whether a path segment, once the router has decoded it, is still one plain segment: no slash or
 * backslash that would move a parameter into another place, no dot segment, no control character.
 * A segment that does not decode is refused as well.
 */
function isPlainSegment(segment: string): boolean {
    if (segment === '' || segment === '.' || segment === '..') {
        return false;
    }
    let decoded: string;
    try {
        decoded = decodeURIComponent(segment);
    } catch {
        return false;
    }
    return decoded !== '.' && decoded !== '..' && !decoded.includes('/') && !decoded.includes('\\') && !CONTROL_CHARACTER.test(decoded);
}

/**
 * Whether an envelope may be injected: `path` (without the query) names a listed route for
 * `method`, segment by segment, case-sensitive like the router. Double slashes, dot segments and
 * encoded slashes, backslashes, dots or control characters are refused, whatever they would match.
 */
export function isCloudTunnelPath(method: string, path: string): boolean {
    if (!path.startsWith('/') || path.includes('\\')) {
        return false;
    }
    const segments = path.split('/').slice(1);
    if (!segments.every(isPlainSegment)) {
        return false;
    }
    return MATCHERS.some((matcher) => matcher.method === method && matcher.pattern.test(path));
}

/**
 * Whether the part of a path after a public app prefix may be routed to the app: empty (the root of
 * the app's api), or plain segments only, with the same rules as `isCloudTunnelPath`. Which methods
 * and paths the app answers is the app's own business.
 */
export function isCloudTunnelAppPath(rest: string): boolean {
    if (rest === '') {
        return true;
    }
    if (!rest.startsWith('/') || rest.includes('\\')) {
        return false;
    }
    return rest.split('/').slice(1).every(isPlainSegment);
}

/** The route patterns of the app api proxy (appProxy.ts) a routed envelope may land on. */
const CLOUD_TUNNEL_APP_ROUTE_URLS: ReadonlyArray<string> = ['/apps/:app/api', '/apps/:app/api/', '/apps/:app/api/*'];

/**
 * Whether the route Fastify chose for an envelope that a public prefix routed to `app` is that
 * app's api proxy: the pattern of the proxy route, and its `app` parameter naming the same app.
 */
export function isCloudTunnelAppRoute(url: string | undefined, params: unknown, app: string): boolean {
    if (url === undefined || !CLOUD_TUNNEL_APP_ROUTE_URLS.includes(url)) {
        return false;
    }
    return typeof params === 'object' && params !== null && (params as { app?: unknown }).app === app;
}

/**
 * Whether the route Fastify chose for a tunnelled request is a listed one: `url` is
 * `request.routeOptions.url`, undefined when no route matched (the not-found handler).
 */
export function isCloudTunnelRoute(method: string, url: string | undefined): boolean {
    return url !== undefined && CLOUD_TUNNEL_ROUTES.some((route) => route.method === method && route.url === url);
}

/**
 * Whether a tunnelled request may go on to the content type its route names, by the bundle's name
 * and the entity: every type may be read, but the guarded system entities (users, roles, tenants,
 * api keys and device sessions, see guardedTypes.ts) are never written through the tunnel, by
 * anyone. They hold the installation's credentials and who holds which rights. Through the tunnel,
 * one leaked key could otherwise set its user's password without the old one, or mint api keys
 * that keep working locally after the administrator has taken the cloud key's `cloudAccess` away;
 * the operator's remedy for a leaked key must end what that key can do.
 *
 * A route that names no content type (`bundleName` or `entityName` undefined) is not judged here.
 */
export function isCloudTunnelContentAccess(method: string, bundleName: string | undefined, entityName: string | undefined): boolean {
    if (method === 'GET' || bundleName === undefined || entityName === undefined) {
        return true;
    }
    return !isGuardedType(contentTypeOf(bundleName, entityName));
}
