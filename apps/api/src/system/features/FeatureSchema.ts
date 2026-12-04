import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFeature } from "./Feature.js";
import Schema from "../schemas/Schema.js";
import ValidationError from "../schemas/ValidationError.js";
import Feature from "./Feature.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { requirementProblems, withoutNullRequires } from "./requirements.js";
import { requiresField } from "./requiresField.js";
import { FEATURE_HID_PREFIX } from "herp-types";

/**
 * @file The schema of a feature configuration. Besides the keys every configuration of a bundle has
 * it holds `enabledByDefault` and `requires`. A broken `requires` list is refused before the build,
 * on the raw data: the build would drop an unknown key of an entry without a word. An empty
 * `requires:` key of a yml (null) is no list. Only an update build keeps the null, there it empties
 * the field. Its build passes the validation options on (e.g. a build without defaults for a
 * configuration's save-back).
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

export default class FeatureSchema extends Schema {

    constructor() {
        super(FEATURE_HID_PREFIX);

        const sysConf = SystemConfigurationService.getInstance();
        const systemField = (name: string) => FieldService.getInstance().getFieldById(sysConf.getHid("field", "system", name));
        this.setField("type", systemField("type"));
        this.setField("bundle", systemField("bundle"));
        this.setField("name", systemField("name"));
        this.setField("label", systemField("label"));
        this.setField("description", systemField("description"));

        this.setField("enabledByDefault", getFieldInstance({
            type: "field", bundle: SYSTEM_BUNDLE, fieldType: "boolean", name: "enabledByDefault", label: "Enabled by default",
            description: "An install review offers the feature switched on", optional: true,
        }));
        this.setField("requires", requiresField("What the feature needs besides the core of its own bundle: cores and features of bundles"));
    }

    build(data: IFeature, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Feature {
        // A feature without a hid yet cannot be named by its own list.
        const self = data?._hid ? { bundle: String(data.bundle ?? ""), feature: String(data._hid) } : undefined;
        const problems = requirementProblems(data?.requires, self);
        if (problems.length) {
            throw new ValidationError({ path: ["requires"], message: problems.join("; ") });
        }
        // An update gets the data as sent: there a null empties the list.
        const fieldsValues = super.build(dataBeforeUpdate ? data : withoutNullRequires(data), dataBeforeUpdate, options);
        return new Feature(fieldsValues.values as IFeature, this);
    }
}
