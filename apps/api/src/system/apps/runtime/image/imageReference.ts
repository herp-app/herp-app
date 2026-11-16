import AppError from "../../AppError.js";

/**
 * @file Image references, read the way Docker reads them.
 *
 * `nginx`, `docker.io/library/nginx:latest` and `index.docker.io/library/nginx` are one image. The
 * daemon normalises a reference before it talks to a registry, and it remembers what it pulled
 * under that normalised name — `RepoDigests` shows it back in familiar form, `nginx@sha256:…`. The
 * registry URL and the comparison against `RepoDigests` only agree with the daemon when the core
 * normalises exactly the same way, so this follows the rules of Docker's own reference package
 * (`splitDockerDomain` and its grammar) rather than guessing at them.
 */

/** The registry a reference names when it names none. */
const DOCKER_HUB = "docker.io";

/** One image reference, normalised. */
export interface IImageReference {
    /** Lower-cased registry host, with its port when one is given — `docker.io` for Docker Hub,
     *  with the legacy `index.docker.io` folded into it. */
    registry: string;
    /** The repository within the registry; a single-segment Hub name gets its `library/` prefix. */
    repository: string;
    /** The tag — `latest` unless a digest pins the reference; kept when both are given. */
    tag?: string;
    /** The digest the reference is pinned to, e.g. `sha256:…`. */
    digest?: string;
}

const LEGACY_DOCKER_HUB = "index.docker.io";
const OFFICIAL_REPOSITORY_PREFIX = "library/";

/** One path component: lower-case alphanumerics, joined by `.`, `_`, `__` or a run of dashes. */
const PATH_COMPONENT = "[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*";
const REPOSITORY = new RegExp(`^${PATH_COMPONENT}(?:/${PATH_COMPONENT})*$`);
const TAG = /^\w[\w.-]{0,127}$/;
const DIGEST = /^[A-Za-z][A-Za-z0-9]*(?:[-_+.][A-Za-z][A-Za-z0-9]*)*:[0-9a-fA-F]{32,}$/;
/** Host labels with an optional port, or a bracketed IPv6 address with an optional port. */
const DOMAIN_COMPONENT = "(?:[a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9])";
const REGISTRY = new RegExp(`^(?:${DOMAIN_COMPONENT}(?:\\.${DOMAIN_COMPONENT})*|\\[[a-fA-F0-9:]+\\])(?::[0-9]+)?$`);

/**
 * Read an image reference the way the daemon does.
 *
 * The first path segment names a registry only when it looks like a host: it contains a `.` or a
 * `:`, is `localhost`, or has an upper-case letter (a repository never does). Everything else
 * lives on Docker Hub, where an official image's single-segment name means `library/<name>`.
 *
 * @throws AppError `badData` when the text is not a reference Docker would accept.
 */
export function parseImageReference(image: string): IImageReference {
    const text = image.trim();
    const at = text.indexOf("@");
    const named = at === -1 ? text : text.slice(0, at);
    const digest = at === -1 ? undefined : text.slice(at + 1);

    // A colon after the last slash starts the tag; one before it belongs to a registry's port.
    const colon = named.lastIndexOf(":");
    const tagged = colon > named.lastIndexOf("/");
    const name = tagged ? named.slice(0, colon) : named;
    const tag = tagged ? named.slice(colon + 1) : undefined;

    const slash = name.indexOf("/");
    const first = slash === -1 ? "" : name.slice(0, slash);
    const namesRegistry = slash !== -1
        && (/[.:]/.test(first) || first === "localhost" || first !== first.toLowerCase());

    let registry = (namesRegistry ? first : DOCKER_HUB).toLowerCase();
    let repository = namesRegistry ? name.slice(slash + 1) : name;
    if (registry === LEGACY_DOCKER_HUB) {
        registry = DOCKER_HUB;
    }
    if (registry === DOCKER_HUB && !repository.includes("/")) {
        repository = `${OFFICIAL_REPOSITORY_PREFIX}${repository}`;
    }

    const valid = REGISTRY.test(registry)
        && REPOSITORY.test(repository)
        && (tag === undefined || TAG.test(tag))
        && (digest === undefined || DIGEST.test(digest));
    if (!valid) {
        throw new AppError("badData", `"${image}" is not an image reference.`);
    }

    return { registry, repository, tag: tag ?? (digest ? undefined : "latest"), digest };
}

/**
 * Where a registry's API lives.
 *
 * Docker Hub's API is not at the host its references name. A loopback registry is spoken to in
 * plain http — Docker treats 127.0.0.0/8 as insecure by default, and so does this; everything else
 * is https.
 */
export function registryEndpoint(registry: string): string {
    if (registry === DOCKER_HUB) {
        return "https://registry-1.docker.io";
    }
    return `${isLoopbackHost(registry) ? "http" : "https"}://${registry}`;
}

/** Whether a host — with or without a port, IPv6 in brackets or bare — is this machine's loopback. */
export function isLoopbackHost(host: string): boolean {
    const value = host.trim().toLowerCase();
    let hostname: string;
    if (value.startsWith("[")) {
        const close = value.indexOf("]");
        if (close === -1 || !/^(?::\d+)?$/.test(value.slice(close + 1))) {
            return false;
        }
        hostname = value.slice(1, close);
    } else {
        // More than one colon is a bare IPv6 address, which carries no port.
        hostname = value.split(":").length > 2 ? value : value.split(":")[0];
    }
    return hostname === "localhost" || hostname === "::1" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

/** Whether two references name the same repository of the same registry, whatever tag or digest. */
export function sameRepository(a: IImageReference, b: IImageReference): boolean {
    return a.registry === b.registry && a.repository === b.repository;
}
