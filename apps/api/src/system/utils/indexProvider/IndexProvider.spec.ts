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

// The IndexProvider keeps its index store in module-level state. To avoid that
// state leaking between tests, the module is reset and freshly re-imported
// before every test, giving each test an isolated, empty index store.
let IndexProvider: typeof import("./index.js").default;

describe("IndexProvider Tests", () => {

    beforeEach(async () => {
        writeYamlFileMock.mockImplementation(() => { });
        readYamlFileMock.mockImplementation(() => ([{ oldIndex: {name: "oldIndex", value: 300 } }]));

        jest.resetModules();
        ({ default: IndexProvider } = await import("./index.js"));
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
        IndexProvider.registerIndex("myCustomIndex");
        let output: IIndex = IndexProvider.indexUp("myCustomIndex");
        expect(output.value).toBe(1);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("rise up index second time", async () => {
        IndexProvider.registerIndex("myCustomIndex");
        IndexProvider.indexUp("myCustomIndex");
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

    it("reset index back to 0", async () => {
        IndexProvider.registerIndex("myCustomIndex", 42);
        let output: IIndex = IndexProvider.resetIndex("myCustomIndex");
        expect(output.value).toBe(0);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("reset index to a custom value", async () => {
        IndexProvider.registerIndex("myCustomIndex", 42);
        let output: IIndex = IndexProvider.resetIndex("myCustomIndex", 5);
        expect(output.value).toBe(5);
    });

    it("reset not existing index", async () => {
        expect(() => {
            IndexProvider.resetIndex("notExistingIndex");
        }).toThrow("Index does not exist");
    });

    it("set reset cron expression (registers index if missing)", async () => {
        let output: IIndex = IndexProvider.setReset("weeklyIndex", "0 0 * * 1");
        expect(output.value).toBe(0);
        expect(output.reset).toBe("0 0 * * 1");
        expect(writeYamlFileMock).toHaveBeenCalled();
    });

    it("clear reset cron expression", async () => {
        IndexProvider.setReset("weeklyIndex", "0 0 * * 1");
        let output: IIndex = IndexProvider.setReset("weeklyIndex", undefined);
        expect(output.reset).toBeUndefined();
    });

});
