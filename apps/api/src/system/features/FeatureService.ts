import type { Hid } from "herp-types";
import type { IFeature } from "./Feature.js";
import type Feature from "./Feature.js";
import type FeatureSchema from "./FeatureSchema.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import SchemaService from "../schemas/SchemaService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { FEATURE_TYPE } from "herp-types";

/**
 * @file The feature registry: boots and reloads the features from the configuration tree and answers
 * them by hid and by bundle. This registry is what "installed" means. A feature is installed when
 * its document is loaded from the tree: the document lies there, it builds and it is not marked
 * deleted. A document that does not build is logged and left out, and the loader skips a document
 * with `deleted: true`. Both lie in the tree and count as not installed.
 *
 * A name names a feature within its bundle. A later document of a loaded bundle and name wins when
 * it carries the same hid or none. One with another hid is left out and reported in the system log,
 * so the first keeps its own hid and content. The feature of the other hid counts as not installed.
 * An empty `_hid:` key of a yml parses to null. That is not another hid, so such a document goes to
 * the build. The build refuses a null hid for every configuration, so the document is left out.
 * A feature is written by hand or by a delivery (`ensureFeature`), there is no designer for it yet.
 */

class FeatureService {
    private static instance: FeatureService;

    private features: Array<Feature> = [];

    private constructor() {}

    public static getInstance(): FeatureService {
        if (!FeatureService.instance) {
            FeatureService.instance = new FeatureService();
        }
        return FeatureService.instance;
    }

    /** Rebuild the features from the configuration files, without a restart (see rebuildRegistry). */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.features], () => this.init());
    }

    public async init(): Promise<void> {
        const documents = await ConfigurationService.getInstance().getConfigurationsByType(FEATURE_TYPE);
        for (const document of documents) {
            const configuration = document as IFeature;
            // A name names a feature within its bundle.
            const sameFeature = (feature: Feature) => feature.name === configuration.name && feature.bundle === String(configuration.bundle);
            const loaded = this.features.find(sameFeature);
            // The same hid again is a second copy of the feature, and the later one wins. Another
            // hid is another feature under a taken name. Loading it would give the first hid the
            // content of the second document. An empty `_hid:` key (null) is no hid.
            if (loaded && configuration._hid != null && String(configuration._hid) !== loaded._hid.toString()) {
                this.reportSecondHid(configuration, loaded);
                continue;
            }
            await setConfiguration<IFeature, FeatureSchema, Feature>(
                configuration,
                SchemaService.getInstance().getSchema(FEATURE_TYPE) as FeatureSchema,
                this.features,
                sameFeature,
            );
        }
    }

    /** Tells the admin that a document was left out: its bundle and name belong to a loaded feature with another hid. */
    private reportSecondHid(configuration: IFeature, loaded: Feature): void {
        SystemLogMessageService.getInstance().log({
            message: `Feature "${configuration.name}" of the bundle ${loaded.bundle} is defined a second time with another hid. `
                + `The document with ${String(configuration._hid)} is not loaded, ${loaded._hid.toString()} stays.`,
            variant: "error",
            source: "server",
            category: "administration",
        });
    }

    public getFeatures(): ReadonlyArray<Feature> {
        return this.features;
    }

    public getFeatureById(id: string | Hid<"Feature">): Feature | undefined {
        return this.features.find((feature) => feature._hid.toString() === id.toString());
    }

    public getFeaturesOfBundle(bundle: string | Hid<"Bundle">): Array<Feature> {
        return this.features.filter((feature) => feature.bundle === bundle.toString());
    }

    /** Whether the feature is installed on this instance: its document is loaded from the configuration tree (see the file comment). */
    public isInstalled(id: string | Hid<"Feature">): boolean {
        return this.getFeatureById(id) !== undefined;
    }
}

export default FeatureService;
