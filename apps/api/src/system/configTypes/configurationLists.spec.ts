import ConfigTypeRegistry from './ConfigTypeRegistry.js';

/**
 * @file Specs of where the configuration lists are described: each type says in its own key rules
 * which of its keys hold lists and what tells their entries apart. The merge and the migrations
 * ask the registry and know no type by name. A planner view tells its capacities apart by their key.
 */
describe('the configuration lists a type describes', () => {
    const listsOf = (type: string) => ConfigTypeRegistry.getInstance().configurationListsOf(type);

    it('a timeline describes the sources other entities add, told apart by their entity', () => {
        expect(listsOf('timeline')).toEqual({ sources: { lists: { plugins: { hid: 'entity' } } } });
    });

    it('an entity describes its search fields, told apart by their path', () => {
        expect(listsOf('entity')).toEqual({ search: { lists: { fields: { text: 'path' } } } });
    });

    it('a view describes the lists inside its type, under the kind of the view, and its actions', () => {
        expect(listsOf('view')).toEqual({
            viewType: { variants: true, lists: { columns: { hid: 'field' }, rowActions: 'hid', itemActions: 'hid', capacities: { text: 'key' } } },
            actions: 'refList',
        });
    });

    it('a form describes its placements and its actions', () => {
        expect(listsOf('form')).toEqual({ layouts: 'slotList', actions: 'refList', actionLayout: 'refList' });
    });

    it('a type without a list, a field and an unknown type have none', () => {
        expect(listsOf('menu')).toEqual({});
        // The lists of a field depend on its field type (fieldListsOf).
        expect(listsOf('field')).toEqual({});
        expect(listsOf('nothing')).toEqual({});
    });
});
