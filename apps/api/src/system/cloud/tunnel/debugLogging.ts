/**
 * @file Whether `DEBUG` would make the tunnel's socket libraries print what they carry.
 *
 * Under Node, socket.io-client resolves to its esm-debug build, which logs through the `debug`
 * package. Those logs hold whole packets: the handshake token and every envelope, consumers' Bearer
 * secrets included. The tunnel therefore refuses to dial while any of the namespaces below is
 * switched on (`debug-logging`), and says so in the status and the system log.
 */

/** Every `debug` namespace of socket.io-client 4.8, engine.io-client 6.6 and socket.io-parser 4.2. */
export const CLOUD_TUNNEL_DEBUG_NAMESPACES = [
    'socket.io-client',
    'socket.io-client:manager',
    'socket.io-client:socket',
    'socket.io-client:url',
    'engine.io-client:socket',
    'engine.io-client:transport',
    'engine.io-client:websocket',
    'engine.io-client:polling',
    'engine.io-client:webtransport',
    'socket.io-parser',
] as const;

/**
 * Whether `name` matches `template`, where `*` stands for any run of characters: debug 4.4's
 * `matchesTemplate` (node_modules/debug/src/common.js), rewritten with the same backtracking.
 */
function matchesTemplate(name: string, template: string): boolean {
    let nameIndex = 0;
    let templateIndex = 0;
    let starIndex = -1;
    let matchIndex = 0;
    while (nameIndex < name.length) {
        if (templateIndex < template.length && (template[templateIndex] === name[nameIndex] || template[templateIndex] === '*')) {
            if (template[templateIndex] === '*') {
                starIndex = templateIndex;
                matchIndex = nameIndex;
                templateIndex++;
            } else {
                nameIndex++;
                templateIndex++;
            }
        } else if (starIndex !== -1) {
            templateIndex = starIndex + 1;
            matchIndex++;
            nameIndex = matchIndex;
        } else {
            return false;
        }
    }
    while (templateIndex < template.length && template[templateIndex] === '*') {
        templateIndex++;
    }
    return templateIndex === template.length;
}

/**
 * The tunnel namespaces a `DEBUG` setting switches on, read the way debug 4.4 reads it (`enable`
 * and `enabled`): entries split at commas and whitespace, a leading `-` excludes, an exclusion wins
 * over any inclusion, and `*` is a wildcard. Empty when the tunnel's packets stay unlogged.
 */
export function tunnelDebugNamespaces(setting: string | undefined): Array<string> {
    const entries = (setting ?? '').trim().replace(/\s+/g, ',').split(',').filter(Boolean);
    const skips = entries.filter((entry) => entry.startsWith('-')).map((entry) => entry.slice(1));
    const names = entries.filter((entry) => !entry.startsWith('-'));
    return CLOUD_TUNNEL_DEBUG_NAMESPACES.filter((namespace) => !skips.some((skip) => matchesTemplate(namespace, skip))
        && names.some((name) => matchesTemplate(namespace, name)));
}
