import * as yaml from 'js-yaml';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { FEATURE_APP, HIDS, TRACKING, featurePackage, masterdataSeed } from '../../../../test/delivery/featurePackage.js';

/**
 * @file The groups per unit on a real tree: the delivery of v1 of the feature package with the
 * core and every feature on. Tracking docks a field into the entity of the core and into
 * masterdata's product, and billing places a field into tracking's
 * form. An owner group writes the key `feature` of its documents. A dock group runs as a dock and
 * never touches the key. So the objects keep the key of the unit that owns them, and a second
 * delivery of the same package changes nothing.
 */

describe('the groups per unit, applied', () => {
    const tree = useDeliveryTree('groups-per-unit');

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    /** The document of a yml in the tree. */
    async function stored(file: string): Promise<Record<string, unknown> | undefined> {
        const content = (await tree.files()).get(file);
        return content === undefined ? undefined : yaml.load(content) as Record<string, unknown>;
    }

    it('leaves the key of the unit that owns an object on it, whatever unit docks into it', async () => {
        await tree.deliver(featurePackage('v1').configurations, FEATURE_APP);

        expect(await tree.ymlKey('safety/entities/order.entity.yml')).toBe('no key');
        expect((await stored('safety/entities/order.entity.yml'))?.fields).toEqual({ note: HIDS.note, trackingCode: HIDS.trackingCode });
        expect(await tree.ymlKey('safety/features/tracking/forms/trackingForm.form.yml')).toBe(`${TRACKING} after bundle`);
        expect(JSON.stringify(await stored('safety/features/tracking/forms/trackingForm.form.yml'))).toContain(HIDS.invoiceNo);
        expect(await tree.ymlKey('masterdata/entities/product.entity.yml')).toBe('no key');
        expect(await tree.heldKey('entity', { _hid: HIDS.order })).toBe('no key');
        expect(await tree.heldKey('form', { _hid: HIDS.trackingForm })).toBe(TRACKING);
    });

    it('runs no operation and writes no file when the same package is delivered again', async () => {
        await tree.deliver(featurePackage('v1').configurations, FEATURE_APP);
        const before = await tree.files();

        const again = await tree.deliver(featurePackage('v1').configurations, FEATURE_APP);

        expect(again).toEqual([]);
        expect(await tree.files()).toEqual(before);
        expect((await tree.review(featurePackage('v1').configurations, FEATURE_APP.bundle)).filter((change) => change.kind !== 'unchanged')).toEqual([]);
    });
});
