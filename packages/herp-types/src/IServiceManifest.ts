import type { HerpId } from "./general.js";
import type { IServiceInstallationData } from "./IMicroservice.js";
import type { IPermission } from "./IPermission.js";

/**
 * A permission a service requests, plus a `required` flag.
 *
 * `required: false` marks the permission as optional — the operator may revoke it at install
 * without disabling the service (graceful degradation). The flag is manifest-only metadata and
 * is stripped before the permission reaches the core install endpoint (which does not accept it).
 */
export type IServiceManifestPermission = Omit<IPermission, "_hid"> & {
    required?: boolean;
};

/**
 * Where a service keeps the things it ships, relative to its working directory.
 *
 * Every entry is optional and every area has a default folder of the same name. Declaring one is
 * how a service says "look here instead"; leaving it out means "the default, if it exists". The
 * difference matters when the folder is not there: a declared path that does not exist is a
 * packaging mistake and stops the service, an absent default folder simply means this service
 * ships nothing of that kind.
 */
export interface IServiceManifestPaths {
    /** Bundle configuration as plain config ymls. Default: `config`. */
    config?: string;
    /** Migration ymls, applied in filename order. Default: `migrations`. */
    migrations?: string;
    /** Release notes, one markdown file per version. Default: `releases`. */
    releases?: string;
    /**
     * Where the service keeps what it *writes*: its api credentials, and whatever else it persists
     * per installation. Default: `configuration`.
     *
     * The odd one out — the others are read at startup and this one is written to at runtime, which
     * is why it is also the folder the core bind-mounts from the host so it survives the container
     * being recreated. Declaring it here is what keeps the two sides in agreement: the service reads
     * from this path, and the core mounts to it. A path that does not exist yet is created rather
     * than being an error, because this folder is an output, not a delivery.
     */
    configuration?: string;
}

/**
 * The single declarative description of a service: identity, version, the permissions it needs,
 * and where the configuration it delivers at install can be found.
 *
 * It lives as `manifest.yml` in the service's working directory and is read by the `HerpService`
 * constructor, so a service states what it is in a file an operator can open — outside the bundle,
 * outside the build, editable without a compiler.
 */
export interface IServiceManifest {
    /** Unique service name, e.g. "shipping.herp.app". */
    name: string;
    /** Human-readable label shown in the herp UI. */
    label: string;
    /** Optional longer description. */
    description?: string;
    /** The bundle this service owns and installs into. */
    bundle: string;
    /**
     * Service identity. Authored today; will become optional and be minted by the core at first
     * registration in a later H1 step.
     */
    hid: HerpId;
    /**
     * The service version, and the only place it is stated.
     *
     * This is what the core compares against the installed version to decide whether an update is
     * pending and which migrations that update spans, so it is the version of the *service* — what
     * the package.json of the source happens to say is a build detail and no longer read.
     */
    version: string;
    /** Permissions the service needs, each flagged required (default) or optional. */
    permissions?: Array<IServiceManifestPermission>;
    /** Where the shipped configuration, migrations and release notes live. */
    paths?: IServiceManifestPaths;
    /**
     * Path to the service's icon, relative to the working directory — svg or png, at most 256 KB.
     *
     * Usually left out: an `icon.svg` or `icon.png` next to the manifest is found by convention.
     * Declaring a path is an intent, and a declared icon that is missing fails the package —
     * exactly the rule the folders follow.
     */
    icon?: string;
    /** Configurations delivered at install (unchanged wire shape). */
    configurations?: IServiceInstallationData["configurations"];
    /**
     * Ensure migrations the service ships. Hand-authored for now; generated from the service's
     * config by the capture tool in a later step. Applied via MigrationService at install.
     */
    migrations?: IServiceInstallationData["migrations"];
    /**
     * Release notes declared inline, merged with whatever the releases folder holds.
     *
     * The folder is the normal way — a version's notes belong in a file the author can edit like any
     * other document. This exists for the same reason the two fields above do: a service that
     * assembles its manifest programmatically should not have to write files to say something.
     */
    releases?: IServiceInstallationData["releases"];
    /** Declared outbound destinations. Declaration only — not enforced until H2. */
    egress?: Array<string>;
}
