import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IBlockDocumentType } from "./BlockDocumentType.js";
import Schema from "../schemas/Schema.js";
import FieldService from "../fields/FieldService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldString from "../fields/fields/FieldString.js";
import FieldMultiple from "../fields/fields/FieldMultiple.js";
import FieldUnknown from "../fields/fields/FieldUnknown.js";
import BlockDocumentType from "./BlockDocumentType.js";

/**
 * @file The schema of a document type record of the block system. The names and the shape of the
 * block descriptors are checked before a record is built (herp-blocks' `appBlocksIssues`), so the
 * descriptors are taken as they are here.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

export default class BlockDocumentTypeSchema extends Schema {
    constructor() {
        super("BlockDocumentType");

        const system = (name: string) => FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", name));
        this.setField("type", system("type"));
        this.setField("bundle", system("bundle"));
        this.setField("label", system("label"));
        this.setField("description", system("description"));

        // Not the system name field: `<app name>/<name>` is longer than a machine name may be.
        this.setField("name", new FieldString({
            type: "field",
            fieldType: "string",
            bundle: BUNDLE,
            name: "name",
            label: "Name",
            description: "The app's name and the name of the document type: <app name>/<name>",
        }));

        // The hid of the app as a text. The app record is never populated into a document type:
        // it holds host, port and installation state.
        this.setField("app", new FieldString({
            type: "field",
            fieldType: "string",
            bundle: BUNDLE,
            name: "app",
            label: "App",
            description: "The app whose renderer draws documents of this type",
        }));

        this.setField("capabilities", new FieldMultiple({
            type: "field",
            fieldType: "multiple",
            bundle: BUNDLE,
            name: "capabilities",
            label: "Capabilities",
            description: "What the renderer can do beyond drawing its blocks",
            optional: true,
            items: {
                type: "field",
                fieldType: "string",
                bundle: BUNDLE,
                name: "capability",
                label: "Capability",
            },
        }));

        this.setField("blocks", new FieldUnknown({
            type: "field",
            fieldType: "unknown",
            bundle: BUNDLE,
            name: "blocks",
            label: "Blocks",
            description: "The block types the renderer draws, with their property descriptors",
        }));
    }

    /** Builds a document type record from the given values, checked against this schema. */
    build(data: IBlockDocumentType, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): BlockDocumentType {
        const built = super.build(data, dataBeforeUpdate, options);
        return new BlockDocumentType(built.values as IBlockDocumentType, this);
    }
}
