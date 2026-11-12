/**
 * @file The public api of an app through herp Cloud: `<slug>.cloud.herp.app/<prefix>/<path>` reaches
 * `/apps/<app>/api/<path>` of the instance, for an app that asks for it in its manifest, that the
 * operator granted, and that the instance's entitlement names (`apps:<hid>`). Core and relay share
 * these rules: a prefix is a short DNS-like name, never a reserved one, and never starts with `_`,
 * which stays free for herp's own paths (`/_herp/…`).
 */

/**
 * Names no app may take as its prefix: the core's own paths (api, app proxy, swagger), the relay's
 * internal and probe paths, and the usual names of platform paths, kept free for herp. Everything
 * starting with `_` is reserved as well, by the pattern.
 */
export const CLOUD_RESERVED_APP_PREFIXES: ReadonlyArray<string> = [
    'api', 'apps', 'documentation',
    'internal', 'healthz', 'readyz', 'livez', 'metrics',
    '.well-known', 'admin', 'auth', 'login', 'ui', 'docs', 'status', 'health',
];

/** 1 to 32 characters: lowercase letters and digits, hyphens only inside. */
export const CLOUD_APP_PREFIX_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

export function isCloudAppPrefix(value: string): boolean {
    return CLOUD_APP_PREFIX_PATTERN.test(value) && !CLOUD_RESERVED_APP_PREFIXES.includes(value);
}

/** The first segment of an absolute path and what follows it, or undefined for `/` or a relative path. */
export function cloudAppPrefixOf(path: string): { prefix: string; rest: string } | undefined {
    if (!path.startsWith('/')) {
        return undefined;
    }
    const slash = path.indexOf('/', 1);
    const prefix = slash === -1 ? path.slice(1) : path.slice(1, slash);
    if (prefix === '') {
        return undefined;
    }
    return { prefix, rest: slash === -1 ? '' : path.slice(slash) };
}
