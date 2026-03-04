import { jest } from '@jest/globals';
import * as Fs from 'fs';
import fsMock from 'mock-fs';

const consoleLogMock = jest.fn<any>();

jest.unstable_mockModule('../system/utils/helper.js', () => {
    return {
        consoleLog: consoleLogMock,
        consoleError: jest.fn(),
        consoleWarn: jest.fn(),
        isOfType: jest.fn(),
        deepOmit: jest.fn(),
        allReferenceValuesToString: jest.fn(),
        forEachValueDeep: jest.fn(),
        alterValueByKeyName: jest.fn(),
        generateChecksum: jest.fn(),
    };
});

const { default: FileAdapter } = await import('./FileAdapter.js');

describe('Tests for the FileAdapter', () => {
    const path = 'path/to/fake/dir/';
    const fileContentRaw = `
type: entity
name: todo
bundle: tasks
label: ToDo
fields:
    - fieldType: string
    - name: done
`;

    const fileContentObject = {
        type: 'entity',
        name: 'todo',
        bundle: 'tasks',
        label: 'ToDo',
        fields: [{ fieldType: 'string' }, { name: 'done' }],
    };

    const fileMultiContentRaw = `---
type: entity
value: 2
---
type: bundle
value: 5`;

    const fileMultiContentObject = [
        {
            type: 'entity',
            value: 2,
        },
        {
            type: 'bundle',
            value: 5,
        },
    ];

    beforeEach(() => {
        fsMock({
            'path/to/fake/dir': {
                'test-file.yml': fileContentRaw,
                'file-with-sub-documents.yml': fileMultiContentRaw,
                'test.regex.yml': fileContentRaw,
                'incorrect.file.extension': fileContentRaw,
                'file-no-Access.yml': fsMock.file({ content: fileContentRaw, mode: 0 }),
                'sub-folder-1': {
                    'sub-file-no-Access.yml': fsMock.file({ content: fileContentRaw, mode: 0 }),
                    'sub-sub-folder': {
                        'recursion-works.yml': fileContentRaw,
                    },
                },
                'empty-folder': {},
                'sub-folder-2-no-Access': fsMock.directory({ items: {}, mode: 0 }),
            },
        });
    });

    afterEach(() => {
        fsMock.restore();
        consoleLogMock.mockClear();
    });
    it('smoke test of FileAdapter', () => {
        expect(FileAdapter.getInstance()).toBeInstanceOf(FileAdapter);
    });

    it('test read file', async () => {
        const filename = 'test-file';
        const fileFormat = 'yml';
        const result = await FileAdapter.getInstance().readFile(path, filename, fileFormat);
        expect(result[0].path).toBe(path);
        expect(result[0].filename).toBe(filename);
        expect(result[0].fileFormat).toBe(fileFormat);
        expect(result[0].data).toStrictEqual(fileContentObject);
    });
    it('test read file with sub-documents', async () => {
        const filename = 'file-with-sub-documents';
        const fileFormat = 'yml';
        const result = await FileAdapter.getInstance().readFile(path, filename, fileFormat);
        expect(result[0].path).toBe(path);
        expect(result[0].filename).toBe(filename);
        expect(result[0].fileFormat).toBe(fileFormat);
        expect([result[0].data, result[1].data]).toStrictEqual(fileMultiContentObject);
    });

    it('test read files of directory', async () => {
        const result = await FileAdapter.getInstance().readFilesInDirectory(path, ['yml']);

        // 4 because the sub-document has 2 entries
        expect(result.length).toBe(4);
        expect(consoleLogMock).toHaveBeenCalledTimes(1);
        expect(consoleLogMock.mock.calls[0][0]).toMatch(/Permission error: Can not read file/);
    });

    it('test read files with regex of directory ', async () => {
        const result = await FileAdapter.getInstance().readFilesInDirectory(path, ['yml'], false, /.regex$/);

        // 4 because the sub-document has 2 entries
        expect(result.length).toBe(1);
        expect(result[0].filename).toBe('test.regex');
    });

    it('test read files of directory recursively', async () => {
        const result = await FileAdapter.getInstance().readFilesInDirectory(path, ['yml', 'yaml'], true);

        expect(result.length).toBe(5);
        expect(consoleLogMock).toHaveBeenCalledTimes(3);
        expect(consoleLogMock.mock.calls[0][0]).toMatch(/Permission error: Can not read file/);
        expect(consoleLogMock.mock.calls[1][0]).toMatch(/Permission error: Can not read file/);
        expect(consoleLogMock.mock.calls[2][0]).toMatch(/Permission error: Can not read directory/);
    });

    it('test write to new file', async () => {
        const fileAdapter = FileAdapter.getInstance();
        const filename = 'newFile';
        const fileFormat = 'yml';
        await fileAdapter.writeFile(fileContentObject, path, filename, fileFormat, ['type']);
        const writtenData = await Fs.promises.readFile(path + filename + '.' + fileFormat, 'utf8');

        // remove whitespace
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');
        const expectedWithoutSpace = fileContentRaw.replace(/\s/g, '');

        expect(writtenDataWithoutSpace).toBe(expectedWithoutSpace);
    });

    it('test write to existing file', async () => {
        const filename = 'test-file';
        const fileFormat = 'yml';
        const newFileContent = {type: 'menu', name: 'todo'};
        const newFileContentRaw = 'type:menuname:todo';
        await FileAdapter.getInstance().writeFile(newFileContent, path, filename, fileFormat, ['label'], false);
        const writtenData = await Fs.promises.readFile(path + filename + '.' + fileFormat, 'utf-8');
        // remove whitespace
        const expectedWithoutSpace = fileContentRaw.replace(/\s/g, '');
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');

        expect(writtenDataWithoutSpace).toBe(newFileContentRaw);
    });

    it('test write new file in a non existing directory', async () => {
        const fileAdapter = FileAdapter.getInstance();
        const filename = 'order.bundle';
        const fileFormat = 'yml';
        await fileAdapter.writeFile(fileContentObject, path + 'order/', filename, fileFormat, ['type']);
        const writtenData = await Fs.promises.readFile(path + 'order/' + filename + '.' + fileFormat, 'utf8');

        // remove whitespace
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');
        const expectedWithoutSpace = fileContentRaw.replace(/\s/g, '');

        expect(writtenDataWithoutSpace).toBe(expectedWithoutSpace);
    });

    it('test overwrite to existing file with sub-documents', async () => {
        const filename = 'file-with-sub-documents';
        const fileContent = {
            type: 'entity',
            value: 1000,
        };
        const fileFormat = 'yml';
        await FileAdapter.getInstance().writeFile(fileContent, path, filename, fileFormat, ['type'], false);
        const writtenData = await Fs.promises.readFile(path + filename + '.' + fileFormat, 'utf-8');
        // remove whitespace
        const expectedWithoutSpace = `---type:entityvalue:1000---type:bundlevalue:5`.replace(/\s/g, '');
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');
        expect(writtenDataWithoutSpace).toBe(expectedWithoutSpace);
    });

    it('test write new data to existing file with sub-documents', async () => {
        const filename = 'file-with-sub-documents';
        const fileFormat = 'yml';
        await FileAdapter.getInstance().writeFile(fileContentObject, path, filename, fileFormat, ['label'], false);
        const writtenData = await Fs.promises.readFile(path + filename + '.' + fileFormat, 'utf-8');
        // remove whitespace
        const expectedWithoutSpace = `${fileMultiContentRaw}---${fileContentRaw}`.replace(/\s/g, '');
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');

        expect(writtenDataWithoutSpace).toBe(expectedWithoutSpace);
    });

    it('test append new data to existing file', async () => {
        const fileAdapter = FileAdapter.getInstance();
        const filename = 'test-file';
        const fileFormat = 'yml';
        await fileAdapter.appendFile(fileContentObject, path, filename, fileFormat);
        const writtenData = await Fs.promises.readFile(path + filename + '.' + fileFormat, 'utf8');

        // remove whitespace
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');
        const expectedWithoutSpace = (fileContentRaw + fileContentRaw).replace(/\s/g, '');

        expect(writtenDataWithoutSpace).toBe(expectedWithoutSpace);
    });

    it('test append new data to new file', async () => {
        const fileAdapter = FileAdapter.getInstance();
        const filename = 'newFile2';
        const fileFormat = 'yml';
        await fileAdapter.appendFile(fileContentObject, path, filename, fileFormat);
        const writtenData = await Fs.promises.readFile(path + filename + '.' + fileFormat, 'utf8');

        // remove whitespace
        const writtenDataWithoutSpace = writtenData.replace(/\s/g, '');
        const expectedWithoutSpace = fileContentRaw.replace(/\s/g, '');

        expect(writtenDataWithoutSpace).toBe(expectedWithoutSpace);
    });

    describe('findFile', () => {

        it('should find a file by matching identifiers', async () => {
            const result = await FileAdapter.getInstance().findFile(path, { type: 'entity', name: 'todo' });

            expect(result).not.toBeNull();
            expect(result!.data).toStrictEqual(fileContentObject);
        });


        it('should find a specific document in a multi-document file', async () => {
            const result = await FileAdapter.getInstance().findFile(path, { type: 'bundle', value: 5 });

            expect(result).not.toBeNull();
            expect(result!.data).toStrictEqual({ type: 'bundle', value: 5 });
        });


        it('should return null when no match is found', async () => {
            const result = await FileAdapter.getInstance().findFile(path, { type: 'nonexistent' });

            expect(result).toBeNull();
        });


        it('should return null for non-existent directory', async () => {
            const result = await FileAdapter.getInstance().findFile('non/existing/dir/', { type: 'entity' });

            expect(result).toBeNull();
        });


        it('should find files in subdirectories (recursive)', async () => {
            const result = await FileAdapter.getInstance().findFile(path, { type: 'entity', bundle: 'tasks' });

            expect(result).not.toBeNull();
            expect(result!.data).toStrictEqual(fileContentObject);
        });
    });


    describe('Error handling', () => {
        it('test read file with wrong extension', async () => {
            const filename = 'incorrect.file';
            const fileFormat = 'extension';

            // @ts-expect-error
            await expect(FileAdapter.getInstance().readFile(path, filename, fileFormat)).rejects.toThrow(
                /^File format for decoding not supported:/,
            );
        });

        it('read non existing file', async () => {
            const filename = 'non-existing-file';
            const fileFormat = 'yml';
            await expect(FileAdapter.getInstance().readFile(path, filename, fileFormat)).rejects.toThrow(/^File does not exist:/);
        });
        it('read non existing directory', async () => {
            await expect(FileAdapter.getInstance().readFilesInDirectory('non/existing/directory/', ['yml', 'yaml'])).rejects.toThrow(
                /^Directory does not exist:/,
            );
        });
        it('write non existing file without auto create', async () => {
            const filename = 'non-existing-file';
            const fileFormat = 'yml';
            await expect(
                FileAdapter.getInstance().writeFile(fileContentObject, path, filename, fileFormat, ['types'], false),
            ).rejects.toThrow(/^File does not exist:/);
        });
        it('permission error on read', async () => {
            const filename = 'file-no-Access';
            const fileFormat = 'yml';
            await expect(FileAdapter.getInstance().readFile(path, filename, fileFormat)).rejects.toThrow(
                /^Permission error: Can not read/,
            );
        });
        it('permission error on write', async () => {
            const filename = 'file-no-Access';
            const fileFormat = 'yml';
            await expect(
                FileAdapter.getInstance().writeFile(fileContentObject, path, filename, fileFormat, ['types']),
            ).rejects.toThrow(/^Permission error: Can not write to/);
        });
        it('permission error on append', async () => {
            const filename = 'file-no-Access';
            const fileFormat = 'yml';
            await expect(FileAdapter.getInstance().appendFile(fileContentObject, path, filename, fileFormat)).rejects.toThrow(
                /^Permission error: Can not append to/,
            );
        });
    });
});
