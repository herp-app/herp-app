import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IEntity } from "./Entity.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import Schema from "../schemas/Schema.js";
import Entity from "./Entity.js";
import FieldReference from "../fields/fields/FieldReference.js";
import FieldDocument from "../fields/fields/FieldDocument.js";
import FieldString from "../fields/fields/FieldString.js";
import { getFieldInstance } from "../fields/fields/index.js";
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of an entity configuration (type, bundle, feature, name, label, its fields,
 * default menu and display, reference label, search settings). Its build passes the validation
 * options on: a build without defaults for a configuration's save-back, and a configuration loaded
 * from the files stages the records it embeds (an inline field definition) in the Resolver cache
 * (`primeResolver`, see setConfiguration).
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the entity belongs to, and a document of the core holds no such key. A load keeps the key, and
 * an update never changes a stored value.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * A Schema that handles entity data structure
 *
 * @export
 * @class EntitySchema
 * @extends {Schema}
 */
export default class EntitySchema extends Schema {

    constructor() {
        super("Entity");

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        const nameDef = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")).getDefinition();
        this.setField("name", getFieldInstance({ ...nameDef, options: { ...nameDef.options } }));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));
        this.setField("fields", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));
        // The three opt-outs an entity can declare. All disable flags: absent means the ordinary
        // behaviour, so nothing here needs a default and an unchecked box never lies about what is
        // stored.
        this.setField("disableTenantScope", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "disableTenantScope")));
        this.setField("disableVersionSnapshot", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "disableVersionSnapshot")));
        this.setField("disableVersion", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "disableVersion")));
        // Optional autosave squash window (minutes); unset = system default, 0 = never squash.
        this.setField("versionSquashWindowMinutes", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "versionSquashWindowMinutes")));

        // Canonical view for a single document of this entity — used by menu-less
        // deep-links (e.g. opening a notification's source). Optional; when unset
        // the first registered Display is used. The entity form gives
        // `defaultMenu` a menu-tree picker via a component override.
        this.setField("defaultMenu", new FieldReference({
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "defaultMenu",
            label: "Default menu",
            description: "Menu opened when deep-linking to a document of this entity",
            optional: true,
            reference: { type: "Menu" },
        }));
        this.setField("defaultDisplay", new FieldReference({
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "defaultDisplay",
            label: "Default display",
            description: "Display used for a document of this entity when no default menu is set",
            optional: true,
            reference: { type: "Display" },
        }));

        // How a document of this entity is labelled wherever it appears as a
        // reference. Without it every reference widget falls back to a generic
        // title/label/name guess, so a type with a meaningful composite label
        // (number + name) had to be configured per widget.
        this.setField("defaultReferenceLabel", new FieldString({
            type: "field",
            bundle: BUNDLE,
            fieldType: "string",
            name: "defaultReferenceLabel",
            label: "Default reference label",
            description: "Label shown for a document of this entity when referenced, e.g. "
                + "{{context(referencedContent:./number)}} {{context(referencedContent:./name)}}",
            optional: true,
            expressions: { mode: "store", allowed: ["context"] },
        }));

        // Search indexing configuration for this entity's content. `enabled`
        // opts the whole type into the search index; once enabled, fields follow
        // the opt-out model declared per field. Mirrors ISchemaSearchConfig.
        this.setField("search", new FieldDocument({
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "search",
            label: "Search",
            description: "Search indexing configuration for this entity's content",
            optional: true,
            fields: {
                // Opts the whole type into the search index. Without this field
                // declared, config validation strips `enabled: true` from the
                // entity yml → every entity reads as not-indexed and search
                // returns nothing (regression once removed here).
                enabled: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "enabled", label: "Enabled", description: "Index this entity's content", optional: true },
                resultDisplay: {
                    type: "field", bundle: BUNDLE, fieldType: "reference", name: "resultDisplay", label: "Result display",
                    description: "Display used to render a search-result row", optional: true,
                    reference: { type: "Display" },
                },
                populateByLevel: { type: "field", bundle: BUNDLE, fieldType: "number", name: "populateByLevel", label: "Populate by level", description: "Reference levels resolved into the index document (default 1)", optional: true },
                populateByPath: {
                    type: "field", bundle: BUNDLE, fieldType: "multiple", name: "populateByPath", label: "Populate by path", description: "Additional reference paths resolved into the index document", optional: true,
                    items: { type: "field", bundle: BUNDLE, fieldType: "string", name: "items", label: "Path" },
                },
                // Per-field-path indexing overrides. Paths not listed are indexed
                // with defaults; list a path to tune or exclude it. Mirrors IFieldSearchConfig.
                fields: {
                    type: "field", bundle: BUNDLE, fieldType: "multiple", name: "fields", label: "Field overrides", description: "Per-field-path search indexing overrides", optional: true,
                    items: {
                        type: "field", bundle: BUNDLE, fieldType: "document", name: "items", label: "Field",
                        fields: {
                            path: { type: "field", bundle: BUNDLE, fieldType: "string", name: "path", label: "Path", description: "Field path within the entity (dot notation)" },
                            indexed: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "indexed", label: "Indexed", description: "Set off to exclude this path", optional: true },
                            searchable: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "searchable", label: "Searchable", optional: true },
                            filterable: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "filterable", label: "Filterable", optional: true },
                            sortable: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "sortable", label: "Sortable", optional: true },
                            boost: { type: "field", bundle: BUNDLE, fieldType: "number", name: "boost", label: "Boost", description: "Ranking weight", optional: true },
                            as: { type: "field", bundle: BUNDLE, fieldType: "enumeration", name: "as", label: "Match mode", optional: true, items: { exact: "Exact", fulltext: "Full-text", autocomplete: "Autocomplete" } },
                        },
                    },
                },
            },
        }));
    }

    /**
     *  Builds an Entity instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Entity}
     * @memberof EntitySchema
     */
    build(data: IEntity, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Entity {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new Entity(fieldsValues.values as IEntity, this);
    }
}