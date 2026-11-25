import type AppService from '../AppService.js';
import AppError from '../AppError.js';
import { applyAppConfigurations } from './applyAppConfigurations.js';
import { validateAppConfigurations } from './validateAppConfigurations.js';
import { matchesInstallationChecksum } from '../package/consent.js';

/**
 * @file Drift repair: put the delivered configuration back the way the app delivered it.
 *
 * Somebody edited what an app shipped, and the way back should not require faking an update. The
 * package is read again and must hash to the consent on record — the ensure operations are
 * idempotent, so re-applying what was already agreed to is safe by construction. A package that no
 * longer matches is an update's business, version bump and review included.
 */

/**
 * Re-apply the delivered configuration of an installed app, under the consent on record.
 *
 * Drift repair: somebody edited what an app delivered, and the way back to the delivered
 * state should not require faking an update. The package is read again and must hash to the
 * recorded consent — the ensure operations are idempotent, so re-applying what was already
 * agreed to is safe by construction. A package that no longer matches is refused: new content
 * is an update's business, version bump and review included.
 */
export async function reapplyConfiguration(service: AppService, id: string): Promise<{ reapplied: boolean }> {
    const app = service.requireAppById(id);
    if (!app.values.installed) {
        throw new AppError('badData', 'The app is not installed — install it instead.');
    }

    // A consent recorded under the old integrity format (bcrypt, or none at all) can never
    // match — but the package did not change, and saying it did would send the operator
    // hunting a difference that does not exist.
    const recorded = String(app.values.installationChecksum ?? '');
    if (!/^[0-9a-f]{64}$/.test(recorded)) {
        throw new AppError(
            'invalidChecksum',
            'The consent on record predates the current integrity format, so nothing can be verified against it. '
            + 'The next reviewed update re-records it — drift repair works from then on.',
        );
    }

    const { data: response } = await service.readInstallation(app);
    if (!matchesInstallationChecksum(response, String(app.values.version ?? ''), recorded)) {
        throw new AppError(
            'invalidChecksum',
            'The package no longer matches what was installed. Raise the version and go through the update — '
            + 're-applying unreviewed content would bypass the consent the review records.',
        );
    }

    // The same gate the install and the update run before their first write: the checksum
    // proves the payload was consented to, not that the environment still satisfies it —
    // and drift repair's premise is that somebody edited exactly that environment.
    await validateAppConfigurations(response.configurations, app.bundle);

    await applyAppConfigurations(app, response.configurations);
    return { reapplied: true };
}
