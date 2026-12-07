import { maskGeneratedHids, renderChanges } from '../../../../test/configTree/configTree.js';
import { expectGolden } from '../../../../test/configTree/golden.js';
import { useDeliveryTree, type IDeliveringApp } from '../../../../test/delivery/deliveryHarness.js';
import {
    FEATURE_APP, SHIPPING_APP, SIDEBAR_LAYOUT, featurePackage, masterdataSeed, shippingPackage, stripFeatures, withoutOwnDocks,
} from '../../../../test/delivery/featurePackage.js';
import { appConfigurationGroups, type ServiceConfiguration } from './appConfigurationGroups.js';

/**
 * @file The delivery of packages without any `feature`, recorded on the code as it was before
 * features came (goldens/delivery.noFeature.golden.txt). Features must leave a package without
 * features exactly as it was, so this golden stays byte-equal and is never recorded again.
 *
 * Two apps deliver into one tree that holds the masterdata seed. The safety app delivers v1 of the
 * feature package without its features and without its docks into own objects. It still docks
 * into masterdata. Then the shipping app delivers the shipping package, whose docks into masterdata
 * come first in the package. For each it renders the groups with every operation and its params,
 * the validation, the review answer (every change as JSON, a key that holds undefined shown too),
 * the operations that ran and what the apply did to the tree. Then both packages are delivered
 * again, which must change nothing. The golden was proven strong with four mutants: every own
 * document taken for a dock, no own-groups-first sort, `feature: null` on every owner operation,
 * and an extra key on every change.
 */

/** JSON that shows a key whose value is undefined, which JSON.stringify would drop. */
function shown(value: unknown): string {
    return JSON.stringify(value, (_key, entry: unknown) => (entry === undefined ? '<undefined>' : entry));
}

/** The tree root and every generated hid masked; the system layout named. */
function maskerOf(root: string): (text: string) => string {
    return (text: string) => maskGeneratedHids(text.split(root).join('<tree>').split(SIDEBAR_LAYOUT).join('Layout.<system sidebar_right>'));
}

describe('the delivery of a package without features', () => {
    const tree = useDeliveryTree('delivery-no-feature');

    /** One app delivery as lines: groups, validation, changes, operations and what the tree became. */
    async function deliveryLines(title: string, configurations: Array<ServiceConfiguration>, app: IDeliveringApp, mask: (text: string) => string): Promise<Array<string>> {
        const lines: Array<string> = [`# ${title}`, '## groups'];
        const { groups, unresolved } = await appConfigurationGroups(configurations, app.bundle);
        for (const group of groups) {
            lines.push(`group ${group.bundleName} (${group.bundleHid}) ${group.owned ? 'owned' : 'dock'}: ${group.configurations.length} document(s)`);
            for (const operation of group.operations) {
                lines.push(`  ${operation.action} ${shown(operation.params)}`);
            }
        }
        lines.push(...unresolved.map((entry) => `unresolved: ${entry}`));

        lines.push('## validation');
        const problems = await tree.validate(configurations, app.bundle);
        lines.push(...problems.length ? problems.map((problem) => `- ${problem}`) : ['(passes)']);

        lines.push('## changes');
        lines.push(...(await tree.review(configurations, app.bundle)).map((change) => shown(change)));

        const before = await tree.files();
        lines.push('## ran');
        try {
            const ran = await tree.deliver(configurations, app);
            lines.push(...ran.length ? ran : ['(no operation)']);
        } catch (e) {
            lines.push(...tree.lastRan(), `error: ${e instanceof Error ? e.message : String(e)}`);
        }
        lines.push('## tree');
        lines.push(renderChanges(before, await tree.files(), mask));
        return lines.map(mask);
    }

    it('delivers as before features came: groups, validation, review, operations and files, and a second delivery changes nothing', async () => {
        await tree.seed(masterdataSeed());
        const mask = maskerOf(tree.root());
        const safety = withoutOwnDocks(stripFeatures(featurePackage('v1').configurations), FEATURE_APP.bundle);

        const lines = [
            ...await deliveryLines('the safety app: v1 without features and without its docks into own objects', safety, FEATURE_APP, mask),
            '',
            ...await deliveryLines('the shipping app: its docks into masterdata first in the package', shippingPackage(), SHIPPING_APP, mask),
            '',
            ...await deliveryLines('the safety app again', safety, FEATURE_APP, mask),
            '',
            ...await deliveryLines('the shipping app again', shippingPackage(), SHIPPING_APP, mask),
        ];

        expectGolden(import.meta.url, 'delivery.noFeature.golden.txt', lines.join('\n'));
    });
});
