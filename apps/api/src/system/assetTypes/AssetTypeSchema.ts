import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAssetType } from "./AssetType.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import Schema from "../schemas/Schema.js";
import AssetType from "./AssetType.js";
import type Field from "../fields/Field.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of an asset type configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the asset type belongs to, and a document of the core holds no such key. A load keeps the key,
 * and an update never changes a stored value.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * Schema for the AssetType configuration (see AssetType.ts). Mirrors the
 * other config schemas (View/Dashboard): system fields for the identity
 * part, inline field definitions for the assetType-specific shape.
 */
export default class AssetTypeSchema extends Schema {

    constructor() {
        super("AssetType");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options, prefix: "assetType" } } as never) as unknown as Field);
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        // Upload gate: which files an Asset of this type may carry.
        this.setField("allowed", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "allowed",
            label: "Allowed files",
            fields: {
                extensions: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "multiple",
                    name: "extensions",
                    label: "File extensions",
                    description: "Accepted extensions without the dot, e.g. pdf",
                    items: {
                        type: "field",
                        bundle: BUNDLE,
                        fieldType: "string",
                        name: "extension",
                        label: "Extension",
                    },
                },
                mimeTypes: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "multiple",
                    name: "mimeTypes",
                    label: "Mime types",
                    optional: true,
                    items: {
                        type: "field",
                        bundle: BUNDLE,
                        fieldType: "string",
                        name: "mimeType",
                        label: "Mime type",
                    },
                },
            },
        }));

        // Author-defined metadata fields — same keyValue shape (field name →
        // field config hid) the entity designer produces for entity fields.
        this.setField("fields", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));

        // Viewer binding: internal kind or embedded-app endpoints.
        this.setField("viewer", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "viewer",
            label: "Viewer",
            optional: true,
            fields: {
                internal: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "document",
                    name: "internal",
                    label: "Internal viewer",
                    optional: true,
                    fields: {
                        kind: {
                            type: "field",
                            bundle: BUNDLE,
                            fieldType: "enumeration",
                            name: "kind",
                            label: "Kind",
                            optional: true,
                            items: {
                                image: "Image",
                                pdf: "PDF",
                                text: "Text",
                                audio: "Audio",
                                video: "Video",
                            },
                        },
                    },
                },
                embedded: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "document",
                    name: "embedded",
                    label: "Embedded viewer",
                    optional: true,
                    fields: {
                        app: {
                            type: "field",
                            bundle: BUNDLE,
                            fieldType: "reference",
                            name: "app",
                            label: "App",
                            optional: true,
                            reference: { type: "App" },
                        },
                        viewEndpoint: {
                            type: "field",
                            bundle: BUNDLE,
                            fieldType: "string",
                            name: "viewEndpoint",
                            label: "View endpoint",
                            optional: true,
                        },
                        editEndpoint: {
                            type: "field",
                            bundle: BUNDLE,
                            fieldType: "string",
                            name: "editEndpoint",
                            label: "Edit endpoint",
                            description: "Absent means view-only",
                            optional: true,
                        },
                    },
                },
            },
        }));

        // App generating the preview image for Assets of this type.
        this.setField("previewService", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "previewService",
            label: "Preview app",
            optional: true,
            fields: {
                app: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "reference",
                    name: "app",
                    label: "App",
                    optional: true,
                    reference: { type: "App" },
                },
                endpoint: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "string",
                    name: "endpoint",
                    label: "Endpoint",
                    optional: true,
                },
            },
        }));

        // Version retention + autosave squashing (see IAssetTypeVersioning).
        this.setField("versioning", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "versioning",
            label: "Versioning",
            optional: true,
            fields: {
                mode: {
                    type: "field", bundle: BUNDLE, fieldType: "enumeration", name: "mode",
                    label: "Mode", optional: true,
                    items: {
                        full: "Keep every version",
                        lastN: "Keep the newest N versions (default)",
                        none: "No version retention",
                    },
                },
                keep: {
                    type: "field", bundle: BUNDLE, fieldType: "number", name: "keep",
                    label: "Versions to keep", optional: true,
                },
                maxAgeDays: {
                    type: "field", bundle: BUNDLE, fieldType: "number", name: "maxAgeDays",
                    label: "Max version age (days)", optional: true,
                },
                squashWindowMinutes: {
                    type: "field", bundle: BUNDLE, fieldType: "number", name: "squashWindowMinutes",
                    label: "Squash window (minutes)", optional: true,
                },
            },
        }));

        this.setField("constraints", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "constraints",
            label: "Constraints",
            optional: true,
            fields: {
                maxBytes: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "number",
                    name: "maxBytes",
                    label: "Max file size (bytes)",
                    optional: true,
                },
            },
        }));

    }

    /**
     * Builds an AssetType instance containing this schema and the given data.
     */
    build(data: IAssetType, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): AssetType {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new AssetType(fieldsValues.values as IAssetType, this);
    }
}
