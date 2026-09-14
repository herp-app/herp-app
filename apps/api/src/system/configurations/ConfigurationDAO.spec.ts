import { jest } from '@jest/globals';
import FileAdapter, { FileData } from '../../adapters/FileAdapter.js';

const consoleWarnMock = jest.fn<any>();

jest.unstable_mockModule('../utils/helper.js', () => {
    return {
        consoleLog: jest.fn(),
        consoleWarn: consoleWarnMock,
        consoleError: jest.fn(),
        isOfType: jest.fn(),
        deepOmit: jest.fn(),
        allReferenceValuesToString: jest.fn(),
        forEachValueDeep: jest.fn(),
        alterValueByKeyName: jest.fn(),
        generateChecksum: jest.fn(),
    };
});

const { default: ConfigurationDAO } = await import('./ConfigurationDAO.js');

describe('Tests for ConfigurationDAO', () => {
    const filesMock = [
        new FileData('/', 'customerConf', 'yml', { type: 'bundle', name: 'customers' }),
        new FileData('/', 'customerConf', 'yml', { type: 'entity', bundle: 'customers', name: 'customer' }),
        new FileData('/', 'productConf', 'yml', { type: 'bundle', name: 'product' }),
        new FileData('/', 'productConf', 'yml', { type: 'entity', bundle: 'product' , name: 'product' }),
    ];

    const readFilesInDirectoryMock = jest.spyOn(FileAdapter.getInstance(), 'readFilesInDirectory');
    readFilesInDirectoryMock.mockImplementation(async () => {
        return filesMock;
    });
    const writeFilesInDirectoryMock = jest.spyOn(FileAdapter.getInstance(), 'writeFile');
    writeFilesInDirectoryMock.mockImplementation(async () => {});

    let configurationDAO: Awaited<ReturnType<typeof ConfigurationDAO.getInstance>>;

    beforeAll(async () => {
        configurationDAO = await ConfigurationDAO.getInstance();
    });

    afterEach(() => {
        consoleWarnMock.mockClear();
        readFilesInDirectoryMock.mockClear();
        writeFilesInDirectoryMock.mockClear();
    });

    it('smoke test of ConfigurationDAO', async () => {
        expect(ConfigurationDAO.getInstance()).toBeInstanceOf(ConfigurationDAO);
    });

    it('should load the configurations', async () => {
        await configurationDAO.loadConfigurations();
        expect(readFilesInDirectoryMock).toHaveBeenCalledTimes(1);
    });

    it('should get all configurations', async () => {
        const result = await configurationDAO.getAll();
        expect(result).toStrictEqual(filesMock.map((el) => el.data));
    });

    it('should only get bundle configurations', async () => {
        const result = await configurationDAO.getAll('bundle');
        expect(result).toStrictEqual([filesMock[0].data, filesMock[2].data]);
    });

    it('should log & remove invalid configuration file', async () => {
        readFilesInDirectoryMock.mockImplementationOnce(async () => {
            return [...filesMock, new FileData('/broken', 'broken', 'yml', { dockerVersion: false })];
        });
        await configurationDAO.loadConfigurations();
        const result = await configurationDAO.getAll();
        // the broken file is filtered out, proving the invalid configuration is removed
        expect(result).toStrictEqual(filesMock.map((el) => el.data));
    });

    it('should create a new configuration', async () => {
        const newConfigMock = { type: 'bundle', name: 'new' };
        await configurationDAO.set(newConfigMock);

        expect(writeFilesInDirectoryMock).toHaveBeenCalledTimes(1);
        expect(writeFilesInDirectoryMock.mock.calls[0][0]).toStrictEqual(newConfigMock);
        expect(writeFilesInDirectoryMock.mock.calls[0][2]).toBe('new.bundle');
        expect(writeFilesInDirectoryMock.mock.calls[0][5]).toBe(true);
    });

    it('files a configuration under the directory it is given, not its (possibly missing) bundle', async () => {
        const newService = { type: 'app', name: 'shipping.herp.app', bundle: 'Bundle.doesnotexist000000000000' };
        await configurationDAO.set(newService, { directory: 'system/apps' });

        expect(writeFilesInDirectoryMock).toHaveBeenCalledTimes(1);
        expect(String(writeFilesInDirectoryMock.mock.calls[0][1]).endsWith('/system/apps')).toBe(true);
        expect(writeFilesInDirectoryMock.mock.calls[0][2]).toBe('shipping.herp.app.app');
    });

    it('remembers where it filed a configuration, so a later write without the directory lands there', async () => {
        const newService = { type: 'app', name: 'shipping.herp.app', bundle: 'Bundle.doesnotexist000000000000' };
        await configurationDAO.set(newService, { directory: 'system/apps' });

        await configurationDAO.set({ ...newService, label: 'Shipping' });

        expect(writeFilesInDirectoryMock).toHaveBeenCalledTimes(2);
        expect(String(writeFilesInDirectoryMock.mock.calls[1][1]).endsWith('/system/apps')).toBe(true);
        expect(writeFilesInDirectoryMock.mock.calls[1][2]).toBe('shipping.herp.app.app');
        expect(writeFilesInDirectoryMock.mock.calls[1][5]).toBe(false);
    });

    it('should override a existing configuration', async () => {
        const newConfigMock = { type: 'entity', bundle: 'customers', name: 'customer', label: 'Our Customers' };
        await configurationDAO.set(newConfigMock);

        expect(writeFilesInDirectoryMock).toHaveBeenCalledTimes(1);
        expect(writeFilesInDirectoryMock.mock.calls[0][0]).toStrictEqual(newConfigMock);
        expect(writeFilesInDirectoryMock.mock.calls[0][2]).toBe('customerConf');
        expect(writeFilesInDirectoryMock.mock.calls[0][5]).toBe(false);
        expect(writeFilesInDirectoryMock.mock.calls[0][5]).toBe(false);
    });

    it('should throw an error because of missing identifiers', async () => {
        await expect(configurationDAO.set({ label: 'new' })).rejects.toThrow(
            /^Data which should be saved as a configuration does not have the required identifier/,
        );
    });


    // The snapshot used to be filled once at boot and never again, so anything reading through this
    // DAO judged against boot state — an app install deciding whether a delivered configuration
    // references a bundle that exists, for one.
    describe('keeping the snapshot in step with what it writes', () => {

        beforeEach(async () => {
            await configurationDAO.loadConfigurations();
        });

        it('makes a newly written configuration readable without reloading from disk', async () => {
            const created = { type: 'entity', bundle: 'customers', name: 'invoice', label: 'Invoice' };

            await configurationDAO.set(created);

            const entities = await configurationDAO.getAll('entity');
            expect(entities).toContainEqual(created);
        });


        it('replaces the previous version rather than adding a second one', async () => {
            const changed = { type: 'entity', bundle: 'customers', name: 'customer', label: 'Our Customers' };

            await configurationDAO.set(changed);

            const customers = (await configurationDAO.getAll('entity'))
                .filter((entry) => entry.bundle === 'customers' && entry.name === 'customer');
            expect(customers).toHaveLength(1);
            expect(customers[0]).toStrictEqual(changed);
        });


        // loadConfigurations skips a soft-deleted config on disk; the snapshot must not keep one
        // alive just because the delete happened to go through here.
        it('drops a configuration that was soft-deleted', async () => {
            await configurationDAO.set({ type: 'entity', bundle: 'customers', name: 'customer', deleted: true });

            const customers = (await configurationDAO.getAll('entity'))
                .filter((entry) => entry.bundle === 'customers' && entry.name === 'customer');
            expect(customers).toHaveLength(0);
        });


        it('matches a bundle on its own name, which has no bundle above it', async () => {
            await configurationDAO.set({ type: 'bundle', name: 'customers', label: 'Customers' });

            const bundles = (await configurationDAO.getAll('bundle')).filter((entry) => entry.name === 'customers');
            expect(bundles).toHaveLength(1);
            expect(bundles[0].label).toBe('Customers');
        });
    });
});
