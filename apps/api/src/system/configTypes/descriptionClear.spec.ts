import _ from 'lodash';
import { designerCase, useDesignerTree } from '../../../test/configTypes/designerCases.js';

/**
 * @file A description cleared in a designer leaves the yml, for every config type a designer saves
 * with one: timeline, form, display, dashboard, persona, field widget, view, asset type, workflow,
 * bundle and entity. Each runs through its designer's path, the type's resolver (a PUT of the whole
 * document), into a real MigrationService and ConfigMigrationAdapter on a temp tree, from which a
 * reload of its service reads back what the saves wrote. A save that does not send the description
 * keeps it; one that clears it to null, or to an empty text, deletes the key from the yml, and the
 * service holds no text any more; the same save again is classified 'unchanged', so it writes
 * nothing; and after a reload the description stays gone.
 * The cases and the harness they run on are shared: test/configTypes/designerCases.ts.
 */

/**
 * The types a designer saves with a description. A menu and a layout have none. A field has one,
 * but its writer passes it through as sent, so a clear of it is no delete of the key.
 */
const TYPES_WITH_A_DESCRIPTION = ['timeline', 'form', 'display', 'dashboard', 'persona', 'fieldWidget', 'view', 'assetType', 'workflow', 'bundle', 'entity'];

const CASES = TYPES_WITH_A_DESCRIPTION.map(designerCase);


describe('a description cleared in a designer leaves the yml, for every config type a designer saves with one', () => {

    const tree = useDesignerTree('herp-description-clear-');

    it.each(CASES)('$type: kept by a save without it, gone for good after a clear to null or to ""', async (c) => {
        const user = tree.user();
        const created = await c.create({ ...c.document(tree.context()), description: 'Ships parcels' }, user);
        const hid = String(created._hid);
        expect((await tree.readYml(c.file)).description).toBe('Ships parcels');

        // The designer's whole document without a description: the stored one stays.
        await c.update(hid, { ..._.omit(await tree.held(c.type, hid), 'description'), label: 'Kept' }, user);
        expect(await tree.readYml(c.file)).toMatchObject({ label: 'Kept', description: 'Ships parcels' });

        for (const cleared of [null, '']) {
            await c.update(hid, { ...(await tree.held(c.type, hid)), description: 'Ships and tracks parcels' }, user);
            expect((await tree.readYml(c.file)).description).toBe('Ships and tracks parcels');
            tree.takeKinds();

            // The string widget clears to null; an empty text is a clear as well.
            await c.update(hid, { ...(await tree.held(c.type, hid)), description: cleared }, user);
            expect('description' in await tree.readYml(c.file)).toBe(false);
            expect((await tree.held(c.type, hid)).description ?? '').toBe('');

            // The same save again changes nothing, so nothing is written.
            await c.update(hid, { ...(await tree.held(c.type, hid)), description: cleared }, user);
            expect(tree.takeKinds()).toEqual(['update', 'unchanged']);
            expect('description' in await tree.readYml(c.file)).toBe(false);

            await tree.reload(c.type);
            expect('description' in await tree.held(c.type, hid)).toBe(false);
            expect(await tree.readYml(c.file)).toMatchObject({ label: 'Kept' });
        }
    });
});
