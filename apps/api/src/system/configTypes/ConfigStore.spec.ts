import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import FileAdapter from '../../adapters/FileAdapter.js';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import type { IValues } from '../fields/BaseCollection.js';
import { DaoConfigStore, FileConfigStore } from './ConfigStore.js';

/**
 * @file The configuration stores: the file store finds documents by a recursive scan (soft-deleted
 * ones included), creates a file by a raw overwrite and makes only the folder it is handed, writes a
 * document back in place within a multi-document file and unlinks a whole file; the DAO store reads
 * raw or substituted and writes through ConfigurationDAO.set into its folder.
 * The folder a create is handed is the row folder of the type. Only a descriptor with a file name of
 * its own may lead one folder deeper (feature), and the generic create then hands that folder.
 */

const BUNDLE = 'Bundle.6ae0c02263af6111bc32e306';
const MENU = 'Menu.6ae0c03e09ef9453ce3e83b8';
const VIEW = 'View.6ae0c03379c220ab3db40c85';

describe('FileConfigStore', () => {
    let root: string;
    let store: FileConfigStore;

    beforeEach(async () => {
        root = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-config-store-'));
        store = new FileConfigStore({ configurationsPath: root, fileAdapter: FileAdapter.getInstance() });
    });

    afterEach(async () => {
        await Fs.promises.rm(root, { recursive: true, force: true });
    });

    it('creates a file by overwriting whatever was there, and finds a soft-deleted document', async () => {
        await Fs.promises.mkdir(Path.join(root, 'b', 'views'), { recursive: true });
        await Fs.promises.writeFile(Path.join(root, 'b', 'views', 'list.view.yml'), '# old\nname: other\n---\nname: third\n');
        await store.create('b/views', 'b/views/list.view.yml', { _hid: VIEW, type: 'view', bundle: BUNDLE, name: 'list', deleted: true });
        expect(await Fs.promises.readFile(Path.join(root, 'b', 'views', 'list.view.yml'), 'utf-8'))
            .toBe(`_hid: ${VIEW}\ntype: view\nbundle: ${BUNDLE}\nname: list\ndeleted: true\n`);
        expect((await store.find({ type: 'view', name: 'list', bundle: BUNDLE }))?.data._hid).toBe(VIEW);
        expect(await store.find({ type: 'view', name: 'other' })).toBeNull();
    });

    it('makes only the folder it is handed: a file below it fails and leaves nothing behind', async () => {
        // No name leads below it: ConfigMigrationAdapter refuses `sub/list` as no config name before
        // a create. The store fails such a path on its own. The generic create hands a type without
        // a file name of its own the row folder (configTypeOperations.spec.ts).
        await expect(store.create('b/views', 'b/views/sub/list.view.yml', { type: 'view', name: 'list' })).rejects.toThrow('ENOENT');
        expect(await Fs.promises.readdir(Path.join(root, 'b', 'views'))).toEqual([]);
    });

    it('writes a document back in place, keeping the other documents of its file (each led by a separator)', async () => {
        const file = Path.join(root, 'b', 'shared.yml');
        await Fs.promises.mkdir(Path.dirname(file), { recursive: true });
        await Fs.promises.writeFile(file, `_hid: ${MENU}\ntype: menu\nname: list\n---\n_hid: ${VIEW}\ntype: view\nname: list\n`);
        const found = await store.find({ type: 'view', name: 'list' });
        expect(found).not.toBeNull();
        if (!found) { return; }
        found.data.label = 'List';
        await store.update(found, ['name', 'type']);
        expect(await Fs.promises.readFile(file, 'utf-8'))
            .toBe(`\n---\n_hid: ${MENU}\ntype: menu\nname: list\n\n---\n_hid: ${VIEW}\ntype: view\nname: list\nlabel: List\n`);
        await store.unlink(found);
        expect(Fs.existsSync(file)).toBe(false);
    });
});


describe('DaoConfigStore', () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('reads raw from the DAO or substituted through ConfigurationService', async () => {
        const raw = [{ type: 'app', name: 'raw' }] as unknown as Array<IValues>;
        const substituted = [{ type: 'app', name: 'substituted' }] as unknown as Array<IValues>;
        const getAll = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockResolvedValue(raw);
        const byType = jest.spyOn(ConfigurationService.getInstance(), 'getConfigurationsByType').mockResolvedValue(substituted);
        expect(await new DaoConfigStore('system/apps', 'raw').readAll('app')).toBe(raw);
        expect(await new DaoConfigStore('system/apps', 'substituted').readAll('app')).toBe(substituted);
        expect(getAll).toHaveBeenCalledWith('app');
        expect(byType).toHaveBeenCalledWith('app');
    });

    it('writes through ConfigurationDAO.set into its folder', async () => {
        const set = jest.spyOn(ConfigurationDAO.getInstance(), 'set').mockResolvedValue(undefined);
        const document = { type: 'app', bundle: BUNDLE, name: 'probe' } as unknown as IValues;
        await new DaoConfigStore('system/apps', 'raw').write(document);
        expect(set).toHaveBeenCalledWith(document, { directory: 'system/apps' });
    });
});
