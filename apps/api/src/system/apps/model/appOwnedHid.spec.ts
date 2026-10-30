import { createHash } from 'node:crypto';
import { isHid } from 'herp-types';
import { appOwnedHid } from './appOwnedHid.js';

/**
 * @file Specs for appOwnedHid: known vectors (computed once, outside the function), stability, one
 * hid per type and app, and the domain separation from the hid of an app's setting field.
 */

const APP_HID = 'App.6ae0c02db369e2a6951eec0b';
const OTHER_APP_HID = 'App.637cb3403a08a75b4489f798';

/** The scheme of a setting field's hid (the app-settings feature's `settingsFieldHid`). */
function settingsFieldHidScheme(appHid: string, path: string): string {
    return `Field.${createHash('sha256').update(`${appHid}\u0000${path}`).digest('hex').slice(0, 24)}`;
}

/** The 24 hex characters of a hid. */
function hexOf(hid: string): string {
    return hid.slice(hid.indexOf('.') + 1);
}


describe('appOwnedHid', () => {

    it('derives the known hids', () => {
        expect(appOwnedHid('AppInstance', APP_HID)).toBe('AppInstance.676f6129a621895a03d3ae33');
        expect(appOwnedHid('AppSettings', APP_HID)).toBe('AppSettings.fe52f67e95238d15b0357085');
        expect(appOwnedHid('AppInstance', OTHER_APP_HID)).toBe('AppInstance.6e8a56439fffa3f90c3f847b');
        expect(appOwnedHid('AppSettings', OTHER_APP_HID)).toBe('AppSettings.dd4a0e401819c2af9fb71591');
    });

    it('is a hid of its type, the same on every call', () => {
        const hid = appOwnedHid('AppInstance', APP_HID);
        expect(isHid(hid)).toBe(true);
        expect(hid).toMatch(/^AppInstance\.[0-9a-f]{24}$/);
        expect(appOwnedHid('AppInstance', APP_HID)).toBe(hid);
    });

    it('differs per type and per app', () => {
        const hexes = [APP_HID, OTHER_APP_HID].flatMap((app) => [hexOf(appOwnedHid('AppInstance', app)), hexOf(appOwnedHid('AppSettings', app))]);
        expect(new Set(hexes).size).toBe(4);
    });

    // A setting field's hid digests `<appHid>\0<path>`, an owned document's `herp:<type>\0<appHid>`:
    // the two meet only for an "app hid" `herp:<type>`, which is no hid.
    it('never shares its hex with a setting field of any app', () => {
        for (const app of [APP_HID, OTHER_APP_HID]) {
            for (const type of ['AppInstance', 'AppSettings'] as const) {
                const owned = hexOf(appOwnedHid(type, app));
                for (const path of [type, `herp:${type}`, app, 'url', '']) {
                    expect(hexOf(settingsFieldHidScheme(app, path))).not.toBe(owned);
                }
                expect(hexOf(settingsFieldHidScheme(`herp:${type}`, app))).toBe(owned);
                expect(isHid(`herp:${type}`)).toBe(false);
            }
        }
    });
});
