import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IContent } from "./Content.js";
import Schema from "../schemas/Schema.js";
import { ValidationMode } from "../schemas/ISchema.js";
import Content from "./Content.js";
import ValidationError from "../schemas/ValidationError.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import EntityService from "../entities/EntityService.js";
import { contentTypeOf } from "herp-types";

/**
 * @file The schema of the records of one entity. Its name is the content type of the entity. It
 * adds the system fields, such as createdBy, deleted and tenant, and builds and checks content
 * records. A default belongs to creating a record, so a read fills none and shows what is stored.
 * A `null` in a create or an update empties a field (nullEmpties).
 */


/**
 * A Schema that handles content data structure
 *
 * @export
 * @class ContentSchema
 * @extends {Schema}
 */
/** The modes that read a stored record rather than author one. */
const READ_MODES: ReadonlyArray<ValidationMode> = [ValidationMode.read, ValidationMode.saveLoad, ValidationMode.saveRead];

export default class ContentSchema extends Schema {

    public bundle: string;
    public entity: string;

    constructor(structure: ISchema, bundle: string, entity: string, ) {
        super(contentTypeOf(bundle, entity));
        this.bundle = bundle;
        this.entity = entity;

        const systemFields: ISchema = {
            createdBy: FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "createdBy")).values,
            createdAt: FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "createdAt")).values,
            updatedBy: FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "updatedBy")).values,
            updatedAt: FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "updatedAt")).values,
            deleted: FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "deleted")).values
        };

        // Inject the tenant reference unless this entity opts out via disableTenantScope:true.
        // Absent means scoped, which is also what an entity definition that is not loaded yet
        // falls back to — the field is never silently dropped.
        const entityDefinition = EntityService.getInstance().getEntityByName(bundle, entity);
        const tenantScoped = (entityDefinition?.values as { disableTenantScope?: boolean } | undefined)?.disableTenantScope !== true;
        if (tenantScoped) {
            systemFields.tenant = FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "tenant")).values;
        }

        // load fields
        this._fields = this.load({
            ...structure,
            ...systemFields,
        }).fields;

        // How a document of this entity is labelled when referenced (LabelService).
        const referenceLabel = (entityDefinition?.values as { defaultReferenceLabel?: unknown } | undefined)?.defaultReferenceLabel;
        this.setReferenceLabel(typeof referenceLabel === "string" ? referenceLabel : undefined);
    }


    /**
     * `prepare` + `build`, narrowed to Content — see `Schema.buildPrepared`.
     */
    async buildPrepared(data: IContent, dataBeforeUpdate?: IContent, options?: ISchemaValidationOptions): Promise<Content> {
        // The overridden `build` already returns Content — only the typing narrows.
        return super.buildPrepared(data, dataBeforeUpdate, options) as Promise<Content>;
    }


    /**
     * Builds a Content instance containing the schema from an entity and the given data
     *
     * @param {*} data
     * @return {*}  {Content}
     * @memberof ContentSchema
     */
    build(data: IContent, dataBeforeUpdate?: IContent, options?: ISchemaValidationOptions): Content {
        try {
            const reading = options?.validationMode !== undefined && READ_MODES.includes(options.validationMode);
            const fieldsValues = super.build(data, dataBeforeUpdate, { ...(reading ? { applyDefaults: false } : {}), nullEmpties: true, ...options });
            return new Content({bundle: this.bundle, entity: this.entity, values: fieldsValues.values}, this);
        } catch (e) {
            if (e instanceof ValidationError) {
                e.schemaName = this.name;
            }
            throw e;
        }
    }
}