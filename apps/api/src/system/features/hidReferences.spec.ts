import { PLACING_KEYS, hidReferencesOf, requiresKeyOf } from './hidReferences.js';

/**
 * @file Specs of the hids a delivered document points at (hidReferences.ts). Every hid-shaped value
 * at any depth counts, so a reference inside a widget configuration or a workflow node config is
 * found too. A value under a `_hid` key is the document's own: a nested block, the action block of
 * a menu and the stable id of a placement are no references. A caller can skip top-level keys: the
 * validation skips `requires` of a bundle yml and a feature yml, and the strict reference check skips
 * the keys that place a document (`bundle`, `feature`, `requires`). The hids come from `herp-cli hid`.
 */

const FIELD = 'Field__string.6b0fee93a2cfb76a99812c68';
const MENU = 'Menu.6b0fee948af0212ec29e96c0';
const ITEM = 'Item.6b0fee940204495c54495e6f';
const BLOCK = 'Field_block_619f681c87672b759323153f_custom.6b0fee94239bbe768a73f4d2';
const WIDGET_TYPE = 'FieldWidgetType.6b0fee94dfb74d8fe549eaa8';
const ENTITY = 'Entity.6b0fee946cab6ac89cdf16d9';
const BUNDLE = 'Bundle.6b0fee950c35d45c92d03afd';
const FEATURE = 'Feature.6b0fee95a8b44b6becd0585a';
const OTHER_BUNDLE = 'Bundle.6b0fee95ce27af77ff0c2ec0';
const NODE = 'WorkflowNode.6b0fee9563eed880381781a1';
const FORM = 'Form.6b0fee95069d2530b5522ad1';
const PARENT_MENU = 'Menu.6b0fee96910e20f11939ba9c';
const WIDGET = 'FieldWidget.6b0fee95887303d8b36c1e32';
const WORKFLOW = 'Workflow.6b0fee969d6e0577c986cb69';
const DISPLAY = 'Display.6b1fe858ee5eb39999333f52';
const LAYOUT = 'Layout.6b06ea67dea5c4f5e2d85116';
const CARD = 'Item.6b1fe85717b4dc1d17c63eea';
const CHILD = 'Item.6b1fe85821eeff8ea7298917';
const OTHER_ITEM = 'Item.6b1fe858a7f5e27208db8fe1';

describe('hidReferencesOf', () => {
    it('finds the hids of a field map, a menu parent and a placement, and never a value under a _hid key', () => {
        const form = {
            _hid: FORM,
            type: 'form',
            bundle: BUNDLE,
            name: 'orderForm',
            entity: ENTITY,
            layouts: [{ slots: [{ _hid: ITEM, slotId: 'left', element: { field: { fieldReference: FIELD } } }] }],
        };
        const menu = { _hid: MENU, type: 'menu', bundle: BUNDLE, name: 'orders', parent: PARENT_MENU, action: { _hid: BLOCK, custom: 'orders' } };

        expect([...hidReferencesOf(form)]).toEqual([BUNDLE, ENTITY, FIELD]);
        expect([...hidReferencesOf(menu)]).toEqual([BUNDLE, PARENT_MENU]);
        expect(hidReferencesOf(menu).has(BLOCK)).toBe(false);
        expect(hidReferencesOf(form).has(ITEM)).toBe(false);
    });

    it('names each hid once, in the order the document holds them', () => {
        const entity = { _hid: ENTITY, type: 'entity', bundle: BUNDLE, name: 'order', fields: { note: FIELD, again: FIELD }, search: [{ field: FIELD }] };

        expect([...hidReferencesOf(entity)]).toEqual([BUNDLE, FIELD]);
    });

    it('finds the hids inside a widget configuration and inside the config of a workflow node', () => {
        const widget = { _hid: WIDGET, type: 'fieldWidget', bundle: BUNDLE, name: 'priceInput', widgetType: WIDGET_TYPE, configuration: { reference: { field: FIELD } } };
        const workflow = {
            _hid: WORKFLOW,
            type: 'workflow',
            bundle: BUNDLE,
            name: 'invoice',
            nodes: [{ _hid: NODE, type: 'createContent', config: { entity: ENTITY, values: [{ field: FIELD, value: 'x' }] } }],
        };

        expect([...hidReferencesOf(widget)]).toEqual([BUNDLE, WIDGET_TYPE, FIELD]);
        expect([...hidReferencesOf(workflow)]).toEqual([BUNDLE, ENTITY, FIELD]);
    });

    it('skips the top-level keys it is asked to skip, and finds the same keys deeper down', () => {
        const feature = {
            _hid: FEATURE,
            type: 'feature',
            bundle: BUNDLE,
            name: 'billing',
            requires: [{ bundle: OTHER_BUNDLE, label: 'Other' }],
            settings: { bundle: OTHER_BUNDLE, feature: FEATURE, requires: [{ bundle: OTHER_BUNDLE }] },
        };
        const field = { _hid: FIELD, type: 'field', bundle: BUNDLE, feature: FEATURE, fieldType: 'string', name: 'invoiceNo' };

        expect([...hidReferencesOf(feature)]).toEqual([BUNDLE, OTHER_BUNDLE, FEATURE]);
        expect([...hidReferencesOf(feature, ['requires'])]).toEqual([BUNDLE, OTHER_BUNDLE, FEATURE]);
        expect([...hidReferencesOf({ ...feature, settings: {} }, ['requires'])]).toEqual([BUNDLE]);
        expect([...hidReferencesOf(feature, PLACING_KEYS)]).toEqual([OTHER_BUNDLE, FEATURE]);
        expect([...hidReferencesOf(field)]).toEqual([BUNDLE, FEATURE]);
        expect([...hidReferencesOf(field, PLACING_KEYS)]).toEqual([]);
    });

    it('takes a hid the document holds itself (a placed card named as parent, a visibility group member) for no reference', () => {
        const display = {
            _hid: DISPLAY,
            type: 'display',
            bundle: BUNDLE,
            name: 'customerDisplay',
            layouts: [{
                layout: LAYOUT,
                visibilityGroups: [{ name: 'editOnly', filter: '{}', members: [CARD] }],
                slots: [
                    { _hid: CARD, slotId: 'main', element: { fieldset: { label: 'Address', variant: 'card' } } },
                    { _hid: CHILD, slotId: 'main', element: { field: { fieldReference: FIELD } }, parent: { placement: CARD, slot: 'content' } },
                ],
            }],
        };
        expect([...hidReferencesOf(display)]).toEqual([BUNDLE, LAYOUT, FIELD]);
        // A placement of another document is still a reference.
        const foreign = { ...display, layouts: [{ layout: LAYOUT, slots: [{ _hid: CHILD, slotId: 'main', parent: { placement: OTHER_ITEM, slot: 'content' } }] }] };
        expect([...hidReferencesOf(foreign)]).toEqual([BUNDLE, LAYOUT, OTHER_ITEM]);
    });

    it('takes a text that only looks like a hid in part for no hid', () => {
        const menu = { _hid: MENU, type: 'menu', name: 'orders', label: `see ${FIELD}`, parent: `${MENU}x`, icon: 'Menu.123' };

        expect([...hidReferencesOf(menu)]).toEqual([]);
    });
});

describe('requiresKeyOf', () => {
    it('names `requires` for a bundle yml and a feature yml only', () => {
        expect(requiresKeyOf({ _hid: BUNDLE, type: 'bundle' })).toEqual(['requires']);
        expect(requiresKeyOf({ _hid: FEATURE, type: 'feature' })).toEqual(['requires']);
        expect(requiresKeyOf({ _hid: FORM, type: 'form' })).toEqual([]);
    });

    it('lets a form keep a key named requires as a reference, while a bundle yml drops it', () => {
        const bundle = { _hid: BUNDLE, type: 'bundle', name: 'safety', requires: [{ bundle: OTHER_BUNDLE }] };
        const form = { _hid: FORM, type: 'form', bundle: BUNDLE, name: 'orderForm', requires: [{ bundle: OTHER_BUNDLE }] };

        expect([...hidReferencesOf(bundle, requiresKeyOf(bundle))]).toEqual([]);
        expect([...hidReferencesOf(form, requiresKeyOf(form))]).toEqual([BUNDLE, OTHER_BUNDLE]);
    });
});
