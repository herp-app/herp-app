import * as yaml from 'js-yaml';
import { jest } from '@jest/globals';
import { FIXTURE_BUNDLE_FILE, FIXTURE_BUNDLE_PATH, FIXTURE_FEATURE_FILE, FIXTURE_FEATURE_PATH, fixtureHid } from '../../../../test/configTree/configTree.js';
import { DEPOT, DEPOT_APP_HID, dependentPackage } from '../../../../test/delivery/dependentPackage.js';
import { BrokenOnPurpose, breakAfter, otherApps, recordOperations, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { BILLING, FEATURE_APP, HIDS, MASTERDATA, SAFETY, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed } from '../../../../test/delivery/featurePackage.js';
import { readTree } from '../../../../test/configTree/treeFiles.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import MigrationService from '../../migrations/MigrationService.js';
import { liveKey } from '../../features/deliverySelection.js';

/**
 * @file Self-test of the delivery harness (test/delivery/deliveryHarness.ts): its readers disagree
 * the way they do in production. A seed is what a boot finds, so the DAO snapshot holds it. A
 * delivery that breaks right after the yml of a feature leaves that yml on disk, while
 * ConfigurationDAO.getAll does not show it until the next reload, because only a load refreshes the
 * snapshot. A load that writes a document back writes it into its yml in place and keeps the key
 * `feature`, and the snapshot follows. The recorder and the break keep the operations that ran.
 * The harness refuses a reload once a spec restored a spy it relies on, so the configuration folder
 * of the server is never read or written.
 *
 * With the option reloadOnApply, an apply reloads the registries the way a running instance does,
 * so a second delivery sees the documents of the first without a reload of its own. The fake
 * delivery context (otherApps) reads the instance once, lists the apps of a bundle without the
 * runner, and answers a package under its consent or the tail of the line that refuses it.
 */

/** The hids ConfigurationDAO.getAll answers. */
function hidsOf(documents: ReadonlyArray<Record<string, unknown>>): Array<string> {
    return documents.map((document) => String(document._hid));
}

describe('the delivery harness', () => {
    const tree = useDeliveryTree('delivery-harness');

    it('holds a seed in the DAO snapshot, as a boot that finds it', async () => {
        expect(await tree.instance()).toEqual([]);
        await tree.seed(masterdataSeed());
        expect(hidsOf(await tree.instance())).toContain(MASTERDATA);
    });

    it('after a break right after the yml of a feature, the disk shows the yml and the DAO does not, until the reload', async () => {
        await tree.seed(masterdataSeed());

        await expect(tree.deliver(featurePackage('v1').configurations, FEATURE_APP, breakAfter('ensureFeature', 'tracking'))).rejects.toThrow(/only applied in part/);

        // The group stopped right after the feature yml: the bundle and tracking are written, billing is not.
        expect(tree.lastRan().slice(0, 2)).toEqual(['ensureBundle safety', 'ensureFeature tracking']);
        expect(tree.lastRan()).not.toContain('ensureFeature billing');
        const files = [...(await tree.files()).keys()];
        expect(files).toContain(FIXTURE_FEATURE_PATH);
        expect(files.filter((file) => file.startsWith('safety/'))).toEqual(['safety/features/tracking/tracking.feature.yml', 'safety/safety.bundle.yml']);

        // The snapshot is stale: no load ran since the seed.
        expect(hidsOf(await tree.instance())).not.toContain(TRACKING);
        expect(hidsOf(await tree.instance())).not.toContain(SAFETY);

        await tree.reload();
        expect(hidsOf(await tree.instance())).toEqual(expect.arrayContaining([SAFETY, TRACKING]));
        expect(hidsOf(await tree.instance())).not.toContain(BILLING);
    });

    it('a load that writes a document back writes it into its yml in place, with its key feature, and the snapshot follows', async () => {
        // A form of tracking as a person wrote it: its placement has no stable id yet, so the load adds one and writes it back.
        const form = 'safety/features/tracking/forms/trackingForm.form.yml';
        await tree.seed({
            [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE,
            [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE,
            'safety/entities/order.entity.yml': yaml.dump({ _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', label: 'Order', fields: {} }),
            [form]: yaml.dump({
                _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, feature: TRACKING, name: 'trackingForm', label: 'Tracking', entity: HIDS.order,
                layouts: [{ layout: SIDEBAR_LAYOUT, slots: [{ slotId: 'left', element: { field: { fieldReference: HIDS.note } } }] }],
            }),
        });

        await tree.reload();

        const written = yaml.load((await tree.files()).get(form) ?? '') as { layouts: Array<{ slots: Array<{ _hid?: string }> }> };
        expect(written.layouts[0].slots[0]._hid).toMatch(/^Item\./);
        expect(await tree.ymlKey(form)).toBe(`${TRACKING} after bundle`);
        const held = (await tree.instance()).find((document) => document._hid === HIDS.trackingForm) as { feature?: string; layouts: Array<{ slots: Array<{ _hid?: string }> }> } | undefined;
        expect(held?.feature).toBe(TRACKING);
        expect(held?.layouts[0].slots[0]._hid).toBe(written.layouts[0].slots[0]._hid);
    });

    // A spec that restores the spies of the harness (jest.restoreAllMocks, say) must not let a reload
    // read the configuration folder of the server, nor write generated hids back into its files.
    it('refuses a reload while a spy it relies on is restored, and leaves the configuration folder of the server as it was', async () => {
        const service = ConfigurationService.getInstance();
        const held = service.loadConfigurations;
        const folder = ConfigurationDAO.getInstance().configurationDir;
        const before = await readTree(folder);
        // As after a restore: the real method, which loads the configuration folder of the server.
        Reflect.set(service, 'loadConfigurations', ConfigurationService.prototype.loadConfigurations);
        try {
            await expect(tree.reload()).rejects.toThrow('a spec restored ConfigurationService.loadConfigurations');
        } finally {
            Reflect.set(service, 'loadConfigurations', held);
        }

        expect(await readTree(folder)).toEqual(before);
    });

    it('records every operation, and a break throws its own error after the record', () => {
        const recorder = recordOperations(breakAfter('ensureFeature', 'tracking'));
        recorder.onOperation({ index: 1, total: 2, action: 'ensureBundle', target: 'safety', status: 'done' });
        expect(() => recorder.onOperation({ index: 2, total: 2, action: 'ensureFeature', target: 'tracking', status: 'done' })).toThrow(BrokenOnPurpose);
        // A failed operation is no break.
        recorder.onOperation({ index: 2, total: 2, action: 'ensureFeature', target: 'tracking', status: 'failed', error: 'x' });
        expect(recorder.ran).toEqual(['ensureBundle safety', 'ensureFeature tracking', 'ensureFeature tracking']);
    });
});

describe('the delivery harness with reloadOnApply', () => {
    const tree = useDeliveryTree('delivery-harness-reload', { reloadOnApply: true });
    /** The core of depot: what a second app delivers on top of safety. */
    const depotCore = dependentPackage('a1').configurations.filter((document) => document.type !== 'feature' && document.feature === undefined);

    it('lets a second delivery see the documents of the first, with no reload in between', async () => {
        await tree.seed(masterdataSeed());
        const safety = featurePackage('v1').configurations;

        await tree.apply(safety, FEATURE_APP, undefined, safety);

        expect(hidsOf(await tree.instance())).toEqual(expect.arrayContaining([SAFETY, TRACKING, BILLING, HIDS.order]));
        expect(await tree.validate(depotCore, DEPOT, dependentPackage('a1').configurations)).toEqual([]);
    });
});

describe('the delivery harness without reloadOnApply', () => {
    const tree = useDeliveryTree('delivery-harness-no-reload');

    it('keeps the snapshot of the last load after an apply', async () => {
        await tree.seed(masterdataSeed());
        const safety = featurePackage('v1').configurations;

        await tree.apply(safety, FEATURE_APP, undefined, safety);

        expect(hidsOf(await tree.instance())).not.toContain(SAFETY);
    });
});

describe('the fake delivery context (otherApps)', () => {
    const tree = useDeliveryTree('delivery-harness-context');

    /** The app of the safety package, and one more app that was added but never installed. */
    const SAFETY_APP = fixtureHid('App', 'app');
    const SHARER_APP = fixtureHid('App', 'sharerApp');

    it('reads the instance once, however often it is asked, from the disk and the DAO', async () => {
        await tree.seed({ ...masterdataSeed(), [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE });
        // The DAO reader is the spy of the harness already: its calls are counted from here on.
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll');
        const liveBefore = live.mock.calls.length;
        const context = otherApps({ runner: DEPOT_APP_HID, apps: [] });

        expect(context.reads()).toBe(0);
        const [first, second] = await Promise.all([context.instance(), context.instance()]);
        const third = await context.instance();
        const read = [scan.mock.calls.length, live.mock.calls.length - liveBefore];
        scan.mockRestore();

        expect(context.reads()).toBe(1);
        expect([second, third]).toEqual([first, first]);
        expect(read).toEqual([1, 1]);
        expect(first.featureYmls.map((yml) => `${yml.hid} ${yml.bundle} ${yml.deleted}`)).toEqual([`${TRACKING} ${SAFETY} false`]);
        expect(first.live.has(liveKey(MASTERDATA, undefined))).toBe(true);
        expect(first.live.has(liveKey(HIDS.product, MASTERDATA))).toBe(true);
    });

    it('lists the apps of a bundle without the runner, installed or not, and none for a bundle no app names', () => {
        const context = otherApps({
            runner: DEPOT_APP_HID,
            apps: [
                { hid: SAFETY_APP, label: 'Safety net', bundle: SAFETY, installed: true, consent: 'matches', busy: true },
                { hid: DEPOT_APP_HID, label: 'Depot', bundle: SAFETY, installed: true, consent: 'matches' },
                { hid: SHARER_APP, label: 'Sharer', bundle: SAFETY, installed: false, consent: 'matches' },
            ],
        });

        expect(context.runner).toBe(DEPOT_APP_HID);
        expect(context.appsOfBundle(SAFETY)).toEqual([
            { hid: SAFETY_APP, label: 'Safety net', bundle: SAFETY, installed: true, busy: true },
            { hid: SHARER_APP, label: 'Sharer', bundle: SAFETY, installed: false },
        ]);
        expect(context.appsOfBundle(MASTERDATA)).toEqual([]);
    });

    it('answers a package under its consent, and the tail of the line for a changed or unreadable one', async () => {
        const safety = featurePackage('v1').configurations;
        const context = otherApps({
            runner: DEPOT_APP_HID,
            apps: [
                { hid: SAFETY_APP, label: 'Safety net', bundle: SAFETY, installed: true, package: safety, version: '1.1.0', consent: 'matches' },
                { hid: SHARER_APP, label: 'Sharer', bundle: SAFETY, installed: true, consent: 'changed', pending: '1.2.0' },
                { hid: fixtureHid('App', 'lostApp'), label: 'Lost', bundle: MASTERDATA, installed: true, consent: 'changed' },
                { hid: fixtureHid('App', 'goneApp'), label: 'Gone', bundle: MASTERDATA, installed: true, consent: 'unreadable', reason: 'the image is gone' },
            ],
        });
        const [safetyApp, sharer] = context.appsOfBundle(SAFETY);
        const [lost, gone] = context.appsOfBundle(MASTERDATA);

        const answer = await context.consentedPackage(safetyApp);
        expect('refused' in answer ? answer.refused : { app: answer.app.hid, version: answer.version, configurations: answer.installation.configurations })
            .toEqual({ app: SAFETY_APP, version: '1.1.0', configurations: safety });
        // The plan puts the unit and the feature in front: `<U> needs feature <F> of app <X>, `.
        expect(await context.consentedPackage(sharer)).toEqual({
            refused: 'whose package no longer matches what was installed — update "Sharer" first (version 1.2.0 is waiting)',
        });
        expect(await context.consentedPackage(lost)).toEqual({ refused: 'whose package no longer matches what was installed — update "Lost" first' });
        expect(await context.consentedPackage(gone)).toEqual({ refused: 'whose package cannot be read: the image is gone' });
        expect(context.asked()).toEqual([SAFETY_APP, SHARER_APP, lost.hid, gone.hid]);
    });
});
