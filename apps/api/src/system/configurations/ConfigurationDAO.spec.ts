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

    let configurationDAO: ConfigurationDAO;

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

    it('files a microservice under system/microservices, not its (possibly missing) bundle', async () => {
        const newService = { type: 'microservice', name: 'shipping.herp.app', bundle: 'Bundle.doesnotexist000000000000' };
        await configurationDAO.set(newService);

        expect(writeFilesInDirectoryMock).toHaveBeenCalledTimes(1);
        expect(String(writeFilesInDirectoryMock.mock.calls[0][1]).endsWith('/system/microservices')).toBe(true);
        expect(writeFilesInDirectoryMock.mock.calls[0][2]).toBe('shipping.herp.app.microservice');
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
});
