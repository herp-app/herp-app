import { describe, expect, it } from '@jest/globals';
import type { IApp } from 'herp-types';
import { assertPublicApiPrefixFree, findPublicApiApp, type IPublicApiCandidate } from './publicApiPrefix.js';

/**
 * @file The public api prefix of an app is unique among the installed apps, and the tunnel finds
 * the app of a prefix only while it is installed.
 */

function candidate(hid: string, values: Partial<IApp>): IPublicApiCandidate {
    return { _hid: hid, name: hid.toLowerCase(), values: { installed: true, ...values } };
}

const shop = candidate('App.6af31a73fe9cef585b2565a4', { publicApiPrefix: 'shop' });
const mcp = candidate('App.6af31a73fe4742701581ffb8', { publicApiPrefix: 'mcp' });
const stale = candidate('App.6af31a739c0e906914e5072f', { publicApiPrefix: 'old', installed: false });

describe('public api prefix', () => {
    it('finds the installed app of a prefix and nothing else', () => {
        expect(findPublicApiApp([shop, mcp, stale], 'shop')).toBe(shop);
        expect(findPublicApiApp([shop, mcp, stale], 'old')).toBeUndefined();
        expect(findPublicApiApp([shop, mcp], 'none')).toBeUndefined();
    });

    it('lets an app keep its own prefix and take a free one', () => {
        expect(() => assertPublicApiPrefixFree([shop, mcp], String(shop._hid), 'shop')).not.toThrow();
        expect(() => assertPublicApiPrefixFree([shop, mcp, stale], 'App.6af31a730e3f209a854e1ef3', 'old')).not.toThrow();
    });

    it('refuses a prefix another installed app holds, naming that app', () => {
        expect(() => assertPublicApiPrefixFree([shop, mcp], 'App.6af31a730e3f209a854e1ef3', 'shop'))
            .toThrow(/shop.*app\.6af31a73fe9cef585b2565a4/);
    });
});
