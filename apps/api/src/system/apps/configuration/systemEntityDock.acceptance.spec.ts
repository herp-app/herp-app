import yaml from 'js-yaml';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import EntityService from '../../entities/EntityService.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { SHIPPING_APP, SHIPPING_BUNDLE, SHIPPING_HIDS } from '../../../../test/delivery/featurePackage.js';

/**
 * @file Acceptance of a dock into an entity the system provides: an app adds a field of its own to
 * the tenants. The system's entity lives in code and has no file on an instance. The delivery makes
 * the file with what the app added, and the entity in use is that file laid over the system's
 * entity: its own fields and settings stay, the docked field is one more. A second delivery changes
 * nothing, another docked field joins the same file, and a file that lists none of the system's
 * fields does not take them away.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const TENANTS = 'Entity.69f0e00100000000000000b1';
const TENANTS_FILE = 'system/entities/tenants.entity.yml';

/** What the shipping app delivers: its bundle, a field of its own, and that field docked into the tenants. */
function shippingOnTenants(fields: Record<string, string> = { carrierName: SHIPPING_HIDS.name }): Array<ServiceConfiguration> {
    return [
        { _hid: SHIPPING_BUNDLE, type: 'bundle', name: 'shipping', label: 'Shipping' },
        { _hid: SHIPPING_HIDS.name, type: 'field', bundle: SHIPPING_BUNDLE, name: 'name', fieldType: 'string', label: 'Name', optional: true },
        { _hid: TENANTS, type: 'entity', bundle: SYSTEM_BUNDLE, name: 'tenants', fields },
    ];
}

/** The keys of the fields the tenants entity has in use. */
function tenantFields(): Array<string> {
    const entity = EntityService.getInstance().getEntityByName('system', 'tenants');
    return Object.keys((entity?.cloneValues().fields ?? {}) as Record<string, unknown>);
}

describe('a dock into an entity the system provides', () => {
    const tree = useDeliveryTree('system-entity-dock', { reloadOnApply: true });

    it('is valid although the instance has no file of the tenants', async () => {
        expect([...(await tree.files()).keys()]).not.toContain(TENANTS_FILE);
        expect(await tree.validate(shippingOnTenants(), SHIPPING_BUNDLE)).toEqual([]);
    });

    it('writes a file of the tenants that holds the docked field and none of the system\'s own', async () => {
        const ran = await tree.deliver(shippingOnTenants(), SHIPPING_APP);

        expect(ran.filter((operation) => operation.startsWith('ensureFieldInEntity'))).toHaveLength(1);
        const stored = yaml.load((await tree.files()).get(TENANTS_FILE) ?? '') as Record<string, unknown>;
        expect(stored).toEqual({
            _hid: TENANTS, type: 'entity', bundle: SYSTEM_BUNDLE, name: 'tenants', label: 'Tenant',
            fields: { carrierName: SHIPPING_HIDS.name },
        });
    });

    it('keeps the fields and the settings of the system\'s entity and adds the docked field', async () => {
        const before = tenantFields();
        expect(before).toEqual(expect.arrayContaining(['name', 'title', 'timezone', 'language', 'baseCurrency', 'logo']));
        expect(before).not.toContain('carrierName');

        await tree.deliver(shippingOnTenants(), SHIPPING_APP);

        expect(tenantFields().sort()).toEqual([...before, 'carrierName'].sort());
        const entity = EntityService.getInstance().getEntityByName('system', 'tenants')?.cloneValues() as Record<string, unknown>;
        expect(entity._hid?.toString()).toBe(TENANTS);
        expect(entity.label).toBe('Tenant');
        // A setting only the system's entity states: the file of the instance does not take it away.
        expect(entity.disableTenantScope).toBe(true);
    });

    it('changes nothing when the same package is delivered again', async () => {
        await tree.deliver(shippingOnTenants(), SHIPPING_APP);
        const files = await tree.files();

        expect(await tree.validate(shippingOnTenants(), SHIPPING_BUNDLE)).toEqual([]);
        expect((await tree.review(shippingOnTenants(), SHIPPING_BUNDLE)).filter((change) => change.kind !== 'unchanged')).toEqual([]);
        await tree.deliver(shippingOnTenants(), SHIPPING_APP);
        expect(await tree.files()).toEqual(files);
    });

    it('adds a second docked field to the same file', async () => {
        await tree.deliver(shippingOnTenants(), SHIPPING_APP);
        await tree.deliver(shippingOnTenants({ carrierName: SHIPPING_HIDS.name, carrierNote: SHIPPING_HIDS.name }), SHIPPING_APP);

        const stored = yaml.load((await tree.files()).get(TENANTS_FILE) ?? '') as { fields: Record<string, string> };
        // The same field under a second key is the operator's rename and is skipped, as for every entity.
        expect(stored.fields).toEqual({ carrierName: SHIPPING_HIDS.name });
        expect(tenantFields()).toEqual(expect.arrayContaining(['name', 'timezone', 'carrierName']));
    });

    it('keeps the system\'s fields for a file an operator wrote that lists only one of its own', async () => {
        await tree.seed({ [TENANTS_FILE]: yaml.dump({ _hid: TENANTS, type: 'entity', bundle: SYSTEM_BUNDLE, name: 'tenants', label: 'Mandant', fields: {} }) });
        await tree.reload();

        expect(tenantFields()).toEqual(expect.arrayContaining(['name', 'title', 'timezone', 'language', 'baseCurrency', 'logo']));
        expect(EntityService.getInstance().getEntityByName('system', 'tenants')?.cloneValues().label).toBe('Mandant');
    });

    it('refuses to dock into an entity of the system bundle that the system does not provide', async () => {
        const unknown: Array<ServiceConfiguration> = shippingOnTenants().map((document) => (document._hid === TENANTS ? { ...document, _hid: SHIPPING_HIDS.carrier, name: 'ledger' } : document));

        expect((await tree.validate(unknown, SHIPPING_BUNDLE)).join('\n')).toMatch(/entity "ledger".*does not have/);
        await expect(tree.deliver(unknown, SHIPPING_APP)).rejects.toThrow(/ledger/);
        expect([...(await tree.files()).keys()].filter((file) => file.includes('ledger'))).toEqual([]);
    });
});
