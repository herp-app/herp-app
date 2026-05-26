import { jest } from '@jest/globals';
import type { IIndex } from "./IIndex.js";

const writeYamlFileMock = jest.fn<any>();
const readYamlFileMock = jest.fn<any>();

jest.unstable_mockModule('./IndexProviderUtils.js', () => {
    return {
        writeYamlFile: writeYamlFileMock,
        readYamlFile: readYamlFileMock,
    };
});

const { default: IndexProvider } = await import("./index.js");


describe("IndexProvider Tests", () => {

    beforeEach(async () => {
        writeYamlFileMock.mockImplementation(() => { });
        readYamlFileMock.mockImplementation(() => ([{ oldIndex: {name: "oldIndex", value: 300 } }]));
    });

    afterEach(async () => {
        writeYamlFileMock.mockClear();
        readYamlFileMock.mockClear();
    });


    it("register new index", async () => {
        let output: IIndex = IndexProvider.registerIndex("myCustomIndex");
        expect(output.value).toBe(0);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("register new index with custom start value", async () => {
        let output: IIndex = IndexProvider.registerIndex("myCustomIndexStart", 200);
        // register again
        let output2: IIndex = IndexProvider.registerIndex("myCustomIndexStart", 400);

        expect(output.value).toBe(200);
        expect(output2.value).toBe(200);
        expect(output.name).toBe("myCustomIndexStart");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("get not existing index", async () => {
        expect(() => {
            let output: IIndex = IndexProvider.getIndex("notExistingIndex");
        }).toThrow("Index does not exist");
    });

    it("rise up index", async () => {
        let output: IIndex = IndexProvider.indexUp("myCustomIndex");
        expect(output.value).toBe(1);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("rise up index second time", async () => {
        let output: IIndex = IndexProvider.indexUp("myCustomIndex");
        expect(output.value).toBe(2);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("rise up not existing index", async () => {
        expect(() => {
            let output: IIndex = IndexProvider.indexUp("notExistingIndex");
        }).toThrow("Index does not exist");
    });

    it("get existing index from file", async () => {
        let output: IIndex = IndexProvider.getIndex("oldIndex");
        expect(output.value).toBe(300);
    });

});
