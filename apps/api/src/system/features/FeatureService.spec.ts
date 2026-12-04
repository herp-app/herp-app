import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import FieldService from "../fields/FieldService.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import Feature from "./Feature.js";
import type { IFeature } from "./Feature.js";
import FeatureService from "./FeatureService.js";

/**
 * @file FeatureService: loads the features of the configuration tree and answers them by hid and by
 * bundle. A feature counts as installed when its document was loaded. A name names a feature within
 * its bundle: a later document of that bundle and name wins when it carries the same hid or none, and
 * is left out and reported when it carries another hid. An empty `_hid:` key (null) is not another
 * hid: such a document does not build, and the load reports it as not loaded. Feature is a
 * registered config type, so SchemaService answers it only once the registry has loaded its schema
 * classes.
 */

const BUNDLE_A = 'Bundle.6b0c9dc5ca24059368734e15';
const BUNDLE_B = 'Bundle.6b0c9dc5138f5fad0053a747';
const SUPPLIER_DATA = 'Feature.6b0c9dc4af1ef5ae44d841aa';
const CUSTOMER_INFO = 'Feature.6b0c9dc4d3194b5fe009945a';
const SUPPLIER_DATA_B = 'Feature.6b0c9dc4b424acbe3e527323';
const NOT_INSTALLED = 'Feature.6b0c9dc4cc04d387869cb654';

describe("FeatureService", () => {
    const features: Array<IFeature> = [
        { _hid: SUPPLIER_DATA, type: "feature", bundle: BUNDLE_A, name: "supplierData", label: "Supplier data" },
        // Every key a feature can hold, so the load specs cover them all.
        {
            _hid: CUSTOMER_INFO, type: "feature", bundle: BUNDLE_A, name: "customerInfo", label: "Customer info",
            description: "Customer specific order information per variant.",
            enabledByDefault: true,
            requires: [
                { bundle: BUNDLE_B, label: "Bundle B" },
                { bundle: BUNDLE_A, feature: SUPPLIER_DATA },
            ],
        },
        // The same name in another bundle is another feature.
        { _hid: SUPPLIER_DATA_B, type: "feature", bundle: BUNDLE_B, name: "supplierData", label: "Supplier data of B" },
    ];

    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");
    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set");
    const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");

    /** The service rebuilt from the given feature documents. */
    async function loaded(documents: Array<IFeature>): Promise<FeatureService> {
        configurationServiceMock.mockImplementation(async (type) => (type === "feature" ? documents : []));
        const service = FeatureService.getInstance();
        await service.reload();
        return service;
    }

    beforeAll(async () => {
        contentSystemConfiguration();
        configurationServiceMock.mockResolvedValue([]);
        configurationDAOMock.mockResolvedValue(undefined);
        await FieldService.getInstance().init();
        await ConfigTypeRegistry.getInstance().loadRuntime();
    });

    afterEach(() => {
        configurationDAOMock.mockClear();
    });

    it("loads the features of the configuration tree", async () => {
        const service = await loaded(features);
        expect(service.getFeatures()).toHaveLength(3);
        expect(service.getFeatures()[0]).toBeInstanceOf(Feature);
        expect(service.getFeatures().map((feature) => feature._hid.toString())).toEqual([SUPPLIER_DATA, CUSTOMER_INFO, SUPPLIER_DATA_B]);
        expect(service.getFeatureById(CUSTOMER_INFO)?.values).toStrictEqual(features[1]);
        // Nothing was generated, so no file is written back.
        expect(configurationDAOMock).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });

    it("answers a feature by its hid", async () => {
        const service = await loaded(features);
        expect(service.getFeatureById(CUSTOMER_INFO)?.name).toBe("customerInfo");
        expect(service.getFeatureById(NOT_INSTALLED)).toBeUndefined();
    });

    it("counts a feature as installed when its document is loaded from the tree", async () => {
        const service = await loaded(features);
        expect(service.isInstalled(SUPPLIER_DATA)).toBe(true);
        expect(service.isInstalled(NOT_INSTALLED)).toBe(false);
    });

    it("answers the features of a bundle", async () => {
        const service = await loaded(features);
        expect(service.getFeaturesOfBundle(BUNDLE_A).map((feature) => feature.name)).toEqual(["supplierData", "customerInfo"]);
        expect(service.getFeaturesOfBundle(BUNDLE_B).map((feature) => feature._hid.toString())).toEqual([SUPPLIER_DATA_B]);
        expect(service.getFeaturesOfBundle('Bundle.6b0c9dc5e64ab829bf71326a')).toEqual([]);
    });

    it("lets a later document of the same bundle and name win when it carries the same hid or none", async () => {
        const service = await loaded([
            ...features,
            { _hid: SUPPLIER_DATA, type: "feature", bundle: BUNDLE_A, name: "supplierData", label: "Supplier data, second file" },
            // A copy without a hid is found by its bundle and name alone.
            { type: "feature", bundle: BUNDLE_B, name: "supplierData", label: "Supplier data of B, second file" },
        ]);
        expect(service.getFeatures().map((feature) => feature._hid.toString())).toEqual([SUPPLIER_DATA, CUSTOMER_INFO, SUPPLIER_DATA_B]);
        expect(service.getFeatureById(SUPPLIER_DATA)?.label).toBe("Supplier data, second file");
        expect(service.getFeatureById(SUPPLIER_DATA_B)?.label).toBe("Supplier data of B, second file");
        // The copy without a hid is written back with the hid of the feature it is a copy of.
        expect(configurationDAOMock).toHaveBeenCalledTimes(1);
        expect(configurationDAOMock.mock.calls[0][0]).toMatchObject({ _hid: SUPPLIER_DATA_B, label: "Supplier data of B, second file" });
        expect(log).not.toHaveBeenCalled();
    });

    it("does not take an empty `_hid:` key of a later document (null) for another hid", async () => {
        const service = await loaded([
            ...features,
            { _hid: null, type: "feature", bundle: BUNDLE_B, name: "supplierData", label: "Supplier data of B, second file" },
        ]);
        // Null is no hid, so no second hid is reported.
        const messages = log.mock.calls.map(([entry]) => entry.message);
        expect(messages.filter((message) => message.includes("second time"))).toEqual([]);
        // The document goes to the build like a copy without a hid. The build refuses a null hid
        // for every configuration, so the document is left out and the first stays as it is.
        // The load reports the document it leaves out, once (setConfiguration).
        expect(messages).toHaveLength(1);
        expect(messages[0]).toContain(`The feature "supplierData" of the bundle ${BUNDLE_B} is not loaded`);
        expect(service.getFeatures().map((feature) => feature._hid.toString())).toEqual([SUPPLIER_DATA, CUSTOMER_INFO, SUPPLIER_DATA_B]);
        expect(service.getFeatureById(SUPPLIER_DATA_B)?.values).toStrictEqual(features[2]);
        expect(configurationDAOMock).not.toHaveBeenCalled();
    });

    it("leaves out a later document of the same bundle and name with another hid, and reports it", async () => {
        const SECOND_HID = NOT_INSTALLED;
        const service = await loaded([
            ...features,
            {
                _hid: SECOND_HID, type: "feature", bundle: BUNDLE_A, name: "customerInfo", label: "Customer info, another feature",
                requires: [{ bundle: BUNDLE_B, feature: SUPPLIER_DATA_B }],
            },
        ]);

        // The first stays installed, with its own hid and its own content.
        expect(service.getFeatures().map((feature) => feature._hid.toString())).toEqual([SUPPLIER_DATA, CUSTOMER_INFO, SUPPLIER_DATA_B]);
        expect(service.isInstalled(CUSTOMER_INFO)).toBe(true);
        expect(service.getFeatureById(CUSTOMER_INFO)?.values).toStrictEqual(features[1]);
        // The second is not installed, although its document lies in the tree.
        expect(service.isInstalled(SECOND_HID)).toBe(false);
        expect(configurationDAOMock).not.toHaveBeenCalled();

        expect(log).toHaveBeenCalledTimes(1);
        const entry = log.mock.calls[0][0];
        expect(entry).toMatchObject({ variant: "error", source: "server", category: "administration" });
        expect(entry.message).toContain("customerInfo");
        expect(entry.message).toContain(BUNDLE_A);
        expect(entry.message).toContain(SECOND_HID);
        expect(entry.message).toContain(CUSTOMER_INFO);
    });

    it("loads a feature whose document has an empty `requires:` key, and writes it back without the key", async () => {
        const service = await loaded([{ ...features[0], requires: null }]);
        expect(service.isInstalled(SUPPLIER_DATA)).toBe(true);
        expect(service.getFeatureById(SUPPLIER_DATA)?.requires).toEqual([]);
        expect(configurationDAOMock).toHaveBeenCalledTimes(1);
        expect(configurationDAOMock.mock.calls[0][0]).toStrictEqual(features[0]);
    });

    it("does not load a feature whose document is invalid, so it is not installed", async () => {
        const service = await loaded([
            features[0],
            { _hid: CUSTOMER_INFO, type: "feature", bundle: BUNDLE_A, name: "customerInfo", label: "Customer info", requires: [{ bundle: "masterdata" }] },
        ]);
        expect(service.getFeatures().map((feature) => feature._hid.toString())).toEqual([SUPPLIER_DATA]);
        expect(service.isInstalled(CUSTOMER_INFO)).toBe(false);
    });

    it("reads the tree again on a reload", async () => {
        const service = await loaded(features);
        expect(service.isInstalled(CUSTOMER_INFO)).toBe(true);
        await loaded([features[0]]);
        expect(service.isInstalled(CUSTOMER_INFO)).toBe(false);
        expect(service.getFeatures()).toHaveLength(1);
    });

    it("is what the registry resolves a Feature hid through", async () => {
        await loaded(features);
        const resolved = await ConfigTypeRegistry.getInstance().resolve(SUPPLIER_DATA);
        expect(resolved?._hid.toString()).toBe(SUPPLIER_DATA);
        expect(await ConfigTypeRegistry.getInstance().resolve(NOT_INSTALLED)).toBeUndefined();
    });
});
