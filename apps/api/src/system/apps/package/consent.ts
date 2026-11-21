import type { IAppMigration, IAppRelease, IAppManifestSidecar, IAppManifestVolume, IAppPublicApi } from 'herp-types';
import type { IPermission } from '../../permissions/Permission.js';
import { createHash } from 'node:crypto';
import { stableStringify } from 'herp-types/utils';

/**
 * @file The consent of the operator for what an app installs. The review (install or update)
 * stores a checksum over the package the operator saw. The install or update later compares the
 * package it is about to apply with that checksum, so nothing is applied that was not reviewed.
 *
 * The checksum is a plain sha256 digest. It is not a secret. It only has to cover the whole
 * package, together with the version it is installed as.
 */

/** What an app would install. This is what the review shows and what the consent covers. */
export interface IAppInstallation {
    configurations: Array<{
        type: string;
        name: string;
    }>;
    permissions: Array<IPermission>;
    /**
     * What the first install adds to the default user role. Present only when the package has
     * some, so a package without them gives the same checksum as before this field existed.
     */
    userRolePermissions?: Array<IPermission>;
    migrations?: Array<IAppMigration>;
    /** All release notes the app ships. The core picks the range it needs. */
    releases?: Array<IAppRelease>;
    /**
     * The ask of the manifest to act as the user. Present only when true, so a package without it
     * gives the same checksum as before this field existed.
     */
    actAsUser?: boolean;
    /** The ask of the manifest for a public api. Present only when asked for. */
    publicApi?: IAppPublicApi;
    /** The sidecars of the manifest. Present only when it has some. */
    sidecars?: Array<IAppManifestSidecar>;
    /** The volumes of the manifest. Present only when it has some. */
    volumes?: Array<IAppManifestVolume>;
}

/** The checksum over a package and the version it would be installed as. The order of keys does not matter. */
export function installationChecksum(installation: IAppInstallation, version: string): string {
    return createHash('sha256')
        .update(stableStringify({ version, installation }))
        .digest('hex');
}

/**
 * Whether a package is the one a recorded consent covers. An empty consent covers nothing: a
 * record without one never counts as reviewed.
 */
export function matchesInstallationChecksum(installation: IAppInstallation, version: string, recorded: string): boolean {
    return Boolean(recorded) && installationChecksum(installation, version) === recorded;
}
