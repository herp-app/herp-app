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
 * The single declarative description of a service: identity, version, the permissions it needs,
 * and the configuration it delivers at install. `defineService` (herp-service) turns this into a
 * running service. It replaces the hand-written `serviceInformation` + `installData` split that
 * each service author previously duplicated in `index.ts`.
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
    /** Single source of the service version — source it from package.json in the service. */
    version: string;
    /** Permissions the service needs, each flagged required (default) or optional. */
    permissions?: Array<IServiceManifestPermission>;
    /** Configurations delivered at install (unchanged wire shape). */
    configurations?: IServiceInstallationData["configurations"];
    /**
     * Ensure migrations the service ships. Hand-authored for now; generated from the service's
     * config by the capture tool in a later step. Applied via MigrationService at install.
     */
    migrations?: IServiceInstallationData["migrations"];
    /**
     * Release notes declared inline, merged with whatever `releasesPath` finds.
     *
     * The folder is the normal way — a version's notes belong in a file the author can edit like any
     * other document. This exists for the same reason the two fields above do: a service that
     * assembles its manifest programmatically should not have to write files to say something.
     */
    releases?: IServiceInstallationData["releases"];
    /** Declared outbound destinations. Declaration only — not enforced until H2. */
    egress?: Array<string>;
}
