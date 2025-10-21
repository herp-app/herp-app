import * as ConfigurationUtils from "./IndexProviderUtils.js";
import { IIndex } from "./IIndex.js";
import IndexProvider from "./index.js";


describe("IndexProvider Tests", () => {

    let writeYmlFileSpy;
    let readYmlFileSpy;

    beforeEach(async () => {
        writeYmlFileSpy = jest.spyOn(ConfigurationUtils, "writeYamlFile");
        writeYmlFileSpy.mockImplementation(() => { });
        readYmlFileSpy = jest.spyOn(ConfigurationUtils, "readYamlFile");
        readYmlFileSpy.mockImplementation(() => ([{ oldIndex: {name: "oldIndex", value: 300 } }]));
    });

    afterEach(async () => {
        writeYmlFileSpy.mockClear();
        readYmlFileSpy.mockClear();
    });
    

    it("register new index", async () => {
        let output: IIndex = IndexProvider.registerIndex("myCustomIndex");
        expect(output.value).toBe(0);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYmlFileSpy).toHaveBeenCalled(); 
    });

    it("register new index with custom start value", async () => {
        let output: IIndex = IndexProvider.registerIndex("myCustomIndexStart", 200);
        // register again
        let output2: IIndex = IndexProvider.registerIndex("myCustomIndexStart", 400);

        expect(output.value).toBe(200);
        expect(output2.value).toBe(200);
        expect(output.name).toBe("myCustomIndexStart");
        expect(writeYmlFileSpy).toHaveBeenCalled(); 
    });

    it("get not existing index", async () => {
        expect(() => {
            let output: IIndex = IndexProvider.getIndex("notExistingIndex");
        }).toThrowError("Index does not exist");
    });

    it("rise up index", async () => {
        let output: IIndex = IndexProvider.indexUp("myCustomIndex");
        expect(output.value).toBe(1);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYmlFileSpy).toHaveBeenCalled();
    });

    it("rise up index second time", async () => {
        let output: IIndex = IndexProvider.indexUp("myCustomIndex");
        expect(output.value).toBe(2);
        expect(output.name).toBe("myCustomIndex");
        expect(writeYmlFileSpy).toHaveBeenCalled();
    });

    it("rise up not existing index", async () => {
        expect(() => {
            let output: IIndex = IndexProvider.indexUp("notExistingIndex");
        }).toThrowError("Index does not exist");
    });

    it("get existing index from file", async () => {
        let output: IIndex = IndexProvider.getIndex("oldIndex");
        expect(output.value).toBe(300);
    });

});
