import { describe, expect, it } from '@jest/globals';
import type { ICloudFeatures } from 'herp-types/cloud';
import { resolveCloudPublicApp } from './publicApps.js';
import type { IPublicApiCandidate } from '../../apps/ingress/publicApiPrefix.js';

/**
 * @file The tunnel's view of a public prefix: the installed app that holds it, by its safe name,
 * and whether the subscription covers it through the feature `apps:<hid>`.
 */

const gateway: IPublicApiCandidate = { _hid: 'App.6af31a73a74da51491c8f143', name: 'gateway.app', values: { installed: true, publicApiPrefix: 'shop' } };
const removed: IPublicApiCandidate = { _hid: 'App.6af31a730e3f209a854e1ef3', name: 'old', values: { installed: false, publicApiPrefix: 'old' } };

describe('resolveCloudPublicApp', () => {
    it('names the app by its safe name and grants it with its app feature', () => {
        const features: ICloudFeatures = { relay: true, 'apps:App.6af31a73a74da51491c8f143': true };
        expect(resolveCloudPublicApp([gateway], 'shop', features)).toEqual({ safeName: 'gateway-app', entitled: true });
    });

    it('marks the app not entitled without its feature, or without any grant', () => {
        expect(resolveCloudPublicApp([gateway], 'shop', { relay: true })).toEqual({ safeName: 'gateway-app', entitled: false });
        expect(resolveCloudPublicApp([gateway], 'shop', { 'apps:App.6af31a73a74da51491c8f143': false })?.entitled).toBe(false);
        expect(resolveCloudPublicApp([gateway], 'shop', undefined)?.entitled).toBe(false);
    });

    it('finds nothing for an unknown prefix or an app that is not installed', () => {
        expect(resolveCloudPublicApp([gateway, removed], 'none', { relay: true })).toBeUndefined();
        expect(resolveCloudPublicApp([gateway, removed], 'old', { relay: true })).toBeUndefined();
    });
});
