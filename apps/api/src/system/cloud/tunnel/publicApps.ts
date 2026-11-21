import type { ICloudFeatures } from 'herp-types/cloud';
import { cloudAppFeature } from 'herp-types/cloud';
import { appSafeName } from 'herp-types/utils';
import { findPublicApiApp } from '../../apps/ingress/publicApiPrefix.js';
import type { IPublicApiCandidate } from '../../apps/ingress/publicApiPrefix.js';
import type { ICloudPublicApp } from './CloudEnvelopeHandler.js';

/**
 * @file The tunnel's view of a public prefix: the installed app that holds it, named by the safe
 * name of its proxy route, and whether the subscription covers it. An app is covered only by its
 * own feature `apps:<hid>` in the verified entitlement; without a grant nothing is covered.
 */

export function resolveCloudPublicApp(apps: ReadonlyArray<IPublicApiCandidate>, prefix: string, features: ICloudFeatures | undefined): ICloudPublicApp | undefined {
    const app = findPublicApiApp(apps, prefix);
    if (app === undefined) {
        return undefined;
    }
    return { safeName: appSafeName(app.name), entitled: features?.[cloudAppFeature(app._hid.toString())] === true };
}
