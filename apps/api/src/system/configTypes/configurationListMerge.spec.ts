import { addedConfigurationListEntries, mergeConfigurationList, removeConfigurationListEntries, configurationListEntryIdentities, type IListBody } from './configurationListMerge.js';

/**
 * @file Specs of the additive list merge a delivery uses: the delivered entries are written, the
 * entries only the instance or another party has stay behind the entry they stood behind, and
 * nothing leaves a list without an explicit removal. Covers reference lists, keyed maps (enum
 * items), slot lists (`layouts`) and a body of lists: a part of a document that holds lists next to
 * plain keys, as a type describes it, with entries told apart by a reference or a text of theirs,
 * and with or without a variant key above the body. For an owner and for a dock. A slot
 * placement is known by its stable id first and by what it shows second.
 */

// Bodies as three types describe theirs. The merge knows none of them by name.
/** As the type of a view: the body sits under its variant (`table`), columns are told apart by their field. */
const VARIANT_BODY: IListBody = { variants: true, lists: { columns: { hid: 'field' }, rowActions: 'hid', itemActions: 'hid' } };
/** As the sources of a timeline: the sources other entities add, told apart by their entity. */
const SOURCES_BODY: IListBody = { lists: { plugins: { hid: 'entity' } } };
/** As the search of an entity: its search fields, told apart by their path. */
const SEARCH_BODY: IListBody = { lists: { fields: { text: 'path' } } };

const FIELD_A = 'Field__string.a00000000000000000000001';
const FIELD_B = 'Field__string.a00000000000000000000002';
const FIELD_C = 'Field__string.a00000000000000000000003';
const FIELD_HIS = 'Field__string.b00000000000000000000001';
const FIELD_DOCK = 'Field__document.c00000000000000000000001';
const LAYOUT = 'Layout.d00000000000000000000001';
const LAYOUT_2 = 'Layout.d00000000000000000000002';
const MENU_A = 'Menu.e00000000000000000000001';
const MENU_B = 'Menu.e00000000000000000000002';
const MENU_HIS = 'Menu.f00000000000000000000001';

const slot = (slotId: string, field: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ slotId, element: { field: { fieldReference: field } }, ...extra });

const text = (slotId: string, body: string): Record<string, unknown> => ({ slotId, element: { text: { body } } });

describe('configurationListMerge', () => {

    describe('refList', () => {

        it('keeps an entry only the instance has, behind the entry it stood behind', () => {
            const merged = mergeConfigurationList('refList', [MENU_A, MENU_HIS, MENU_B], [MENU_A, MENU_B], 'owner');
            expect(merged).toEqual([MENU_A, MENU_HIS, MENU_B]);
        });

        it('lets the delivery order its own entries and puts a new one where the delivery has it', () => {
            const merged = mergeConfigurationList('refList', [MENU_A, MENU_HIS, MENU_B], [MENU_B, 'Menu.e00000000000000000000003', MENU_A], 'owner');
            expect(merged).toEqual([MENU_B, 'Menu.e00000000000000000000003', MENU_A, MENU_HIS]);
        });

        it('appends what a dock delivers and keeps everything else', () => {
            const merged = mergeConfigurationList('refList', [MENU_A, MENU_B], [MENU_HIS], 'dock');
            expect(merged).toEqual([MENU_A, MENU_B, MENU_HIS]);
        });

        it('changes nothing when it runs a second time', () => {
            const once = mergeConfigurationList('refList', [MENU_A, MENU_B], [MENU_HIS], 'dock');
            expect(mergeConfigurationList('refList', once, [MENU_HIS], 'dock')).toEqual(once);
        });

        it('takes the delivered list when the instance has none', () => {
            expect(mergeConfigurationList('refList', undefined, [MENU_A], 'owner')).toEqual([MENU_A]);
        });

        it('never removes an entry for an empty delivery', () => {
            expect(mergeConfigurationList('refList', [MENU_A], [], 'owner')).toEqual([MENU_A]);
        });
    });

    describe('keyedMap', () => {

        it('writes the delivered items and keeps the items only the instance has', () => {
            const existing = { created: { label: 'Created' }, production: { label: 'In production' }, done: { label: 'Done' } };
            const delivered = { created: { label: 'Order created', color: 'primary' }, done: { label: 'Done' } };
            const merged = mergeConfigurationList('keyedMap', existing, delivered, 'owner') as Record<string, unknown>;
            expect(merged).toEqual({
                created: { label: 'Order created', color: 'primary' },
                production: { label: 'In production' },
                done: { label: 'Done' },
            });
            expect(Object.keys(merged)).toEqual(['created', 'production', 'done']);
        });

        it('adds a new delivered item at its delivered place', () => {
            const merged = mergeConfigurationList('keyedMap', { a: 'A', c: 'C' }, { a: 'A', b: 'B', c: 'C' }, 'owner') as Record<string, unknown>;
            expect(Object.keys(merged)).toEqual(['a', 'b', 'c']);
        });
    });

    describe('slotList', () => {

        it('keeps a placement only the instance has and updates the delivered ones', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_HIS), slot('main', FIELD_B)] }];
            const delivered = [{ layout: LAYOUT, slots: [slot('top', FIELD_A, { labelPlacement: 'left' }), slot('main', FIELD_B)] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'owner')).toEqual([{
                layout: LAYOUT,
                slots: [slot('top', FIELD_A, { labelPlacement: 'left' }), slot('top', FIELD_HIS), slot('main', FIELD_B)],
            }]);
        });

        it('moves a delivered placement to its new slot instead of adding a second one', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_B)] }];
            const delivered = [{ layout: LAYOUT, slots: [slot('main', FIELD_A), slot('top', FIELD_B)] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'owner')).toEqual([{
                layout: LAYOUT, slots: [slot('main', FIELD_A), slot('top', FIELD_B)],
            }]);
        });

        it('keeps a second placement of the same field the instance added', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('side', FIELD_A)] }];
            const delivered = [{ layout: LAYOUT, slots: [slot('top', FIELD_A)] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'owner')).toEqual(existing);
        });

        it('docks placements into a layout and leaves its other keys and placements alone', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A)], visibilityGroups: [{ name: 'g', filter: '{}', members: ['top'] }] }];
            const delivered = [{ layout: LAYOUT, slots: [slot('price-data', FIELD_DOCK)] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'dock')).toEqual([{
                layout: LAYOUT,
                slots: [slot('top', FIELD_A), slot('price-data', FIELD_DOCK)],
                visibilityGroups: [{ name: 'g', filter: '{}', members: ['top'] }],
            }]);
        });

        it('keeps a docked placement when the owner delivers its form again', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('price-data', FIELD_DOCK)] }];
            const delivered = [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_C)] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'owner')).toEqual([{
                layout: LAYOUT, slots: [slot('top', FIELD_A), slot('price-data', FIELD_DOCK), slot('top', FIELD_C)],
            }]);
        });

        it('keeps a layout entry only the instance has and adds a delivered one', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A)] }];
            const delivered = [{ layout: LAYOUT_2, slots: [slot('top', FIELD_B)] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'owner')).toEqual([...existing, ...delivered]);
        });

        it('updates a text of the owner in place, by its slot and position', () => {
            const existing = [{ layout: LAYOUT, slots: [text('top', 'old'), slot('top', FIELD_HIS)] }];
            const delivered = [{ layout: LAYOUT, slots: [text('top', 'new')] }];
            expect(mergeConfigurationList('slotList', existing, delivered, 'owner')).toEqual([{
                layout: LAYOUT, slots: [text('top', 'new'), slot('top', FIELD_HIS)],
            }]);
        });

        describe('with stable ids', () => {
            const ID_X = 'Item.aaaaaaaaaaaaaaaaaaaaaaaa';
            const ID_Y = 'Item.bbbbbbbbbbbbbbbbbbbbbbbb';
            const merged = (existing: Array<unknown>, delivered: Array<unknown>): unknown =>
                (mergeConfigurationList('slotList', [{ layout: LAYOUT, slots: existing }], [{ layout: LAYOUT, slots: delivered }], 'owner') as Array<{ slots: unknown }>)[0].slots;

            it('knows a delivered placement by its id, also when it shows another field now', () => {
                expect(merged([slot('top', FIELD_A, { _hid: ID_X })], [slot('top', FIELD_B, { _hid: ID_X })]))
                    .toEqual([slot('top', FIELD_B, { _hid: ID_X })]);
            });

            it('falls back to what a placement shows when the instance has no id or another one, and takes the delivered id', () => {
                expect(merged([slot('top', FIELD_A)], [slot('main', FIELD_A, { _hid: ID_X })])).toEqual([slot('main', FIELD_A, { _hid: ID_X })]);
                expect(merged([slot('top', FIELD_A, { _hid: ID_Y })], [slot('main', FIELD_A, { _hid: ID_X })])).toEqual([slot('main', FIELD_A, { _hid: ID_X })]);
            });

            it('keeps the id of the instance when the delivery has none', () => {
                expect(merged([slot('top', FIELD_A, { _hid: ID_Y })], [slot('main', FIELD_A)])).toEqual([slot('main', FIELD_A, { _hid: ID_Y })]);
            });

            it('leaves a second placement of the same field with an id of its own alone', () => {
                const existing = [slot('top', FIELD_A, { _hid: ID_X }), slot('side', FIELD_A, { _hid: ID_Y })];
                expect(merged(existing, [slot('top', FIELD_A, { _hid: ID_X })])).toEqual(existing);
            });

            it('never lets a delivered text take over a text of the instance that has an id of its own', () => {
                const his = { ...text('top', 'his'), _hid: ID_Y };
                const app = { ...text('top', 'app'), _hid: ID_X };
                expect(merged([his], [app])).toEqual([his, app]);
            });

            it('lets a delivered text with an id take the place of the one delivered before ids', () => {
                const app = { ...text('top', 'new'), _hid: ID_X };
                expect(merged([text('top', 'old')], [app])).toEqual([app]);
            });

            // Every instance gives a placement an id when it loads its ymls. An app that ships its
            // texts without ids must still find them again, or each update would add them once more.
            it('lets a delivered text without an id update the text of its slot that got an id on the instance', () => {
                const minted = { ...text('top', 'old'), _hid: ID_Y };
                expect(merged([minted], [text('top', 'new')])).toEqual([{ ...text('top', 'new'), _hid: ID_Y }]);
                expect(merged([minted], [text('top', 'old')])).toEqual([minted]);
            });

            // The same app later ships ids: its unchanged text is the one the instance gave an id.
            it('lets a delivered text with an id take over the same text under the id of the instance', () => {
                const minted = { ...text('top', 'same'), _hid: ID_Y };
                const shipped = { ...text('top', 'same'), _hid: ID_X };
                expect(merged([minted], [shipped])).toEqual([shipped]);
            });

            it('removes exactly the placement of an id', () => {
                const value = [{ layout: LAYOUT, slots: [slot('top', FIELD_A, { _hid: ID_X }), slot('side', FIELD_A, { _hid: ID_Y })] }];
                expect(removeConfigurationListEntries('slotList', value, ID_Y)).toEqual({
                    value: [{ layout: LAYOUT, slots: [slot('top', FIELD_A, { _hid: ID_X })] }],
                    removed: 1,
                });
            });
        });

        it('merges visibility groups by name', () => {
            const existing = [{ layout: LAYOUT, slots: [], visibilityGroups: [{ name: 'his', filter: '{}', members: ['a'] }] }];
            const delivered = [{ layout: LAYOUT, slots: [], visibilityGroups: [{ name: 'app', filter: '{}', members: ['b'] }] }];
            const merged = mergeConfigurationList('slotList', existing, delivered, 'owner') as Array<Record<string, unknown>>;
            expect(merged[0].visibilityGroups).toEqual([
                { name: 'his', filter: '{}', members: ['a'] },
                { name: 'app', filter: '{}', members: ['b'] },
            ]);
        });

        it('does not hand out the delivered objects themselves', () => {
            const delivered = [{ layout: LAYOUT, slots: [slot('top', FIELD_A)] }];
            const merged = mergeConfigurationList('slotList', undefined, delivered, 'owner') as Array<{ slots: Array<Record<string, unknown>> }>;
            merged[0].slots[0].slotId = 'changed';
            expect(delivered[0].slots[0].slotId).toBe('top');
        });
    });

    describe('a body of lists under a variant key', () => {

        it('merges the columns and row actions of a table and writes its other keys', () => {
            const existing = { table: { columns: [{ field: FIELD_A, sortable: true }, FIELD_HIS], rowActions: [MENU_A, MENU_HIS], settings: { dense: false } } };
            const delivered = { table: { columns: [{ field: FIELD_A, sortable: false }, { field: FIELD_B }], rowActions: [MENU_A], settings: { dense: true } } };
            expect(mergeConfigurationList(VARIANT_BODY, existing, delivered, 'owner')).toEqual({
                table: {
                    columns: [{ field: FIELD_A, sortable: false }, FIELD_HIS, { field: FIELD_B }],
                    rowActions: [MENU_A, MENU_HIS],
                    settings: { dense: true },
                },
            });
        });

        it('docks a column and leaves the other keys of the table alone', () => {
            const existing = { table: { columns: [{ field: FIELD_A }], settings: { dense: false } } };
            const delivered = { table: { columns: [{ field: FIELD_DOCK }], settings: { dense: true } } };
            expect(mergeConfigurationList(VARIANT_BODY, existing, delivered, 'dock')).toEqual({
                table: { columns: [{ field: FIELD_A }, { field: FIELD_DOCK }], settings: { dense: false } },
            });
        });

        it('lets the owner replace a view of another kind', () => {
            const delivered = { table: { columns: [{ field: FIELD_A }] } };
            expect(mergeConfigurationList(VARIANT_BODY, { kanban: { columns: FIELD_A } }, delivered, 'owner')).toEqual(delivered);
        });

        it('refuses a dock into a body of another variant, and names both', () => {
            expect(() => mergeConfigurationList(VARIANT_BODY, { kanban: { columns: FIELD_A } }, { table: { columns: [{ field: FIELD_DOCK }] } }, 'dock'))
                .toThrow('it is a kanban, the dock delivers entries of a table');
        });

        it('merges only the lists the description names, another list of the body is a plain key', () => {
            const described: IListBody = { variants: true, lists: { rowActions: 'hid' } };
            const existing = { table: { columns: [FIELD_A, FIELD_HIS], rowActions: [MENU_HIS] } };
            const delivered = { table: { columns: [FIELD_B], rowActions: [MENU_A] } };
            expect(mergeConfigurationList(described, existing, delivered, 'owner')).toEqual({ table: { columns: [FIELD_B], rowActions: [MENU_HIS, MENU_A] } });
            expect(mergeConfigurationList(described, existing, delivered, 'dock')).toEqual({ table: { columns: [FIELD_A, FIELD_HIS], rowActions: [MENU_HIS, MENU_A] } });
        });
    });

    describe('a body of lists told apart by a reference', () => {
        const ORDER = 'Entity.a00000000000000000000010';
        const MAIL = 'Entity.b00000000000000000000010';
        const NOTE = 'Entity.c00000000000000000000010';
        const plugin = (entity: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
            ({ entity, parentReferenceField: 'customer', datetimeField: 'createdAt', label: 'Entry', ...extra });

        it('keeps the sources other parties added when the owner delivers its timeline', () => {
            const existing = { versions: true, comments: true, plugins: [plugin(NOTE), plugin(MAIL), plugin(ORDER)] };
            const delivered = { versions: true, comments: false, plugins: [plugin(NOTE, { label: 'Note' })] };
            expect(mergeConfigurationList(SOURCES_BODY, existing, delivered, 'owner')).toEqual({
                versions: true, comments: false, plugins: [plugin(NOTE, { label: 'Note' }), plugin(MAIL), plugin(ORDER)],
            });
        });

        it('keeps the sources of the instance when the owner delivers none', () => {
            const existing = { versions: true, comments: true, plugins: [plugin(MAIL)] };
            expect(mergeConfigurationList(SOURCES_BODY, existing, { versions: true, comments: true }, 'owner')).toEqual(existing);
        });

        it('docks a source and leaves the switches of the timeline alone', () => {
            const existing = { versions: true, comments: true, plugins: [plugin(NOTE)] };
            const delivered = { versions: false, plugins: [plugin(ORDER)] };
            expect(mergeConfigurationList(SOURCES_BODY, existing, delivered, 'dock')).toEqual({
                versions: true, comments: true, plugins: [plugin(NOTE), plugin(ORDER)],
            });
        });

        it('names its sources by their entity and removes one by it', () => {
            const value = { versions: true, plugins: [plugin(NOTE), plugin(ORDER)] };
            expect(configurationListEntryIdentities(SOURCES_BODY, value)).toEqual([NOTE, ORDER]);
            expect(removeConfigurationListEntries(SOURCES_BODY, value, ORDER)).toEqual({ value: { versions: true, plugins: [plugin(NOTE)] }, removed: 1 });
        });
    });

    describe('a body of lists told apart by a text', () => {
        const existing = { enabled: true, resultDisplay: 'Display.a00000000000000000000001', fields: [{ path: 'sku', as: 'exact' }, { path: 'averpSku' }, { path: 'title' }] };

        it('keeps the search fields other parties added when the owner delivers its entity', () => {
            const delivered = { enabled: true, resultDisplay: 'Display.a00000000000000000000002', fields: [{ path: 'sku', sortable: true }, { path: 'title' }] };
            expect(mergeConfigurationList(SEARCH_BODY, existing, delivered, 'owner')).toEqual({
                enabled: true, resultDisplay: 'Display.a00000000000000000000002',
                fields: [{ path: 'sku', sortable: true }, { path: 'averpSku' }, { path: 'title' }],
            });
        });

        it('docks a search field and leaves the settings of the search alone', () => {
            const delivered = { enabled: false, fields: [{ path: 'priceTable', indexed: false }] };
            expect(mergeConfigurationList(SEARCH_BODY, existing, delivered, 'dock')).toEqual({
                ...existing, fields: [...existing.fields, { path: 'priceTable', indexed: false }],
            });
        });

        it('names its fields by their path and removes one by it', () => {
            expect(configurationListEntryIdentities(SEARCH_BODY, existing)).toEqual(['sku', 'averpSku', 'title']);
            expect(removeConfigurationListEntries(SEARCH_BODY, existing, 'averpSku')).toEqual({
                value: { ...existing, fields: [{ path: 'sku', as: 'exact' }, { path: 'title' }] }, removed: 1,
            });
        });
    });

    describe('configurationListEntryIdentities', () => {

        it('names what a slot list places and what a view lists', () => {
            expect(configurationListEntryIdentities('slotList', [{ layout: LAYOUT, slots: [slot('top', FIELD_A), text('top', 'x')] }]))
                .toEqual([FIELD_A, 'text@top']);
            expect(configurationListEntryIdentities(VARIANT_BODY, { table: { columns: [{ field: FIELD_A }, FIELD_B], rowActions: [MENU_A] } }))
                .toEqual([FIELD_A, FIELD_B, MENU_A]);
            expect(configurationListEntryIdentities('keyedMap', { a: 1, b: 2 })).toEqual(['a', 'b']);
            expect(configurationListEntryIdentities('refList', [MENU_A])).toEqual([MENU_A]);
        });
    });

    describe('addedConfigurationListEntries', () => {

        it('counts the delivered entries the instance does not have yet', () => {
            const existing = [{ layout: LAYOUT, slots: [slot('top', FIELD_A)] }];
            const delivered = [{ layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_DOCK)] }];
            expect(addedConfigurationListEntries('slotList', existing, delivered)).toBe(1);
            expect(addedConfigurationListEntries('refList', [MENU_A], [MENU_A])).toBe(0);
            expect(addedConfigurationListEntries('keyedMap', undefined, { a: 1 })).toBe(1);
        });
    });

    describe('removeConfigurationListEntries', () => {

        it('removes a placement from every layout of a slot list', () => {
            const value = [
                { layout: LAYOUT, slots: [slot('top', FIELD_A), slot('top', FIELD_B)] },
                { layout: LAYOUT_2, slots: [slot('top', FIELD_A)] },
            ];
            expect(removeConfigurationListEntries('slotList', value, FIELD_A)).toEqual({
                value: [{ layout: LAYOUT, slots: [slot('top', FIELD_B)] }, { layout: LAYOUT_2, slots: [] }],
                removed: 2,
            });
        });

        it('removes an item, a reference and a column', () => {
            expect(removeConfigurationListEntries('keyedMap', { a: 1, b: 2 }, 'a')).toEqual({ value: { b: 2 }, removed: 1 });
            expect(removeConfigurationListEntries('refList', [MENU_A, MENU_B], MENU_B)).toEqual({ value: [MENU_A], removed: 1 });
            expect(removeConfigurationListEntries(VARIANT_BODY, { table: { columns: [{ field: FIELD_A }, FIELD_B], rowActions: [MENU_A] } }, FIELD_B))
                .toEqual({ value: { table: { columns: [{ field: FIELD_A }], rowActions: [MENU_A] } }, removed: 1 });
        });

        it('says so when there was nothing to remove', () => {
            expect(removeConfigurationListEntries('refList', [MENU_A], MENU_B)).toEqual({ value: [MENU_A], removed: 0 });
            expect(removeConfigurationListEntries('slotList', undefined, FIELD_A)).toEqual({ value: undefined, removed: 0 });
        });
    });
});
