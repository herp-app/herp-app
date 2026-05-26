import type { IPersona } from "../system/personas/Persona.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import Persona from "../system/personas/Persona.js";
import PersonaSchema from "../system/personas/PersonaSchema.js";
import PersonaService from "../system/personas/PersonaService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { SystemMenusHid } from "../system/personas/PersonaSystemConfigurations.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FilterService from "../system/filters/FilterService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import Resolver from "../system/resolver/Resolver.js";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Persona",
    type: "allow",
    schema: `Persona`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Persona",
    type: "allow",
    schema: `Persona`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Persona",
    type: "allow",
    schema: `Persona`,
    actions: ["create"],
});


/**
 * Service singleton to work with personas
 *
 * @class PersonaService
 */
class PersonaResolver {
    private static instance: PersonaResolver;
    
    /**
     * Creates an instance of PersonaService.
     * @memberof PersonaService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): PersonaResolver {
        if (!PersonaResolver.instance) {
            PersonaResolver.instance = new PersonaResolver();
        }

        return PersonaResolver.instance;
    }


    private async _populatePrimaryMenu (props: {data: Persona}): Promise<IPersona> {
        const {data} = props;

        let output: IPersona = await populateByLevel({maxLevel: 1, data, exclude: [["bundle"]]}) as IPersona;

        return output;
    }

    /**
     * Returns all Personas for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Persona>>}
     * @memberof PersonaResolver
     */
    public async getPersonas(args: {
        user: User;
        filter?: IFilter<IPersona>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IPersona>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("persona");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            fields: {
                ...args?.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const personas = PersonaService.getInstance().getPersonas({skip, limit, sort, filter});

        // Populate
        const data: Array<IPersona> = [];
        for (const item of personas.data) {
            // Strip off admin persona when no permissions are set
            const adminPermission = PermissionService.getInstance().createPermission({
                label:"Admin", 
                type: "allow",
                schema: `Special`,
                fields: ["admin"],
                actions: ["all"]
            });
            if (item._hid.toString() === SystemMenusHid.Admin && !PermissionService.getInstance().permission(adminPermission, roles).hasAccess()) {
                continue;
            }
            
            data.push(item.getValuesSave());
        }
        
        return {
            data: permissionReadChecker.applyPermissionOnContents(data),
            length: data.length,
        };
    }


    /**
     * Returns a specific Persona by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Persona>}
     * @memberof PersonaResolver
     */
    public async getPersonaById(id: string, user: User): Promise<Partial<IPersona>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const persona = PersonaService.getInstance().getPersonaById(id);
        if (!persona) {
            return undefined;
        }

        return  permissionReadChecker.applyPermissionOnContent(persona);
    }


    /**
     * Creates a Persona with user context
     *
     * @param {IPersona} persona
     * @param {User} user
     * @return {*}  {Promise<Persona>}
     * @memberof PersonaResolver
     */
    public async createPersona(persona: IPersona, user: User): Promise<Partial<IPersona>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, persona);

        const schema = SchemaService.getInstance().getSchema("persona");
        const personaToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(persona) as IPersona,
            type: "persona",
            _hid: undefined,
        });
        const personaCreated = await PersonaService.getInstance().createPersona(personaToCreate.values as IPersona);

        const output = await this._populatePrimaryMenu({data: personaCreated});

        // Trigger events
        EventLogService.getInstance().emit({
            source: ["persona", (await Resolver.resolve("Bundle", personaCreated.bundle)).name, personaCreated.name], 
            action: "create", 
            name: "persona:create", 
            payload: {data: personaCreated._hid.toString()},
        });

        return  PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(output);
    }

    /**
     * Update a Persona with user context
     *
     * @param {IPersona} persona
     * @param {User} user
     * @return {*}  {Promise<Persona>}
     * @memberof PersonaResolver
     */
    public async updatePersona(id: string, persona: Partial<IPersona>, user: User): Promise<Partial<IPersona>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, persona);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(persona);

        const loadedPersona = await PersonaService.getInstance().getPersonaById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("persona");
        const personaUpdateData = schemaUpdate.build(toUpdateWithPermission as IPersona, loadedPersona.values);

        // // perform the update and getting the complete data without handling permission back
        const personaUpdated = await PersonaService.getInstance().updatePersona(id, personaUpdateData.values);

        const output = await this._populatePrimaryMenu({data: personaUpdated});

        EventLogService.getInstance().emit({
            source: ["persona", (await Resolver.resolve("Bundle", personaUpdated.bundle)).name, personaUpdated.name], 
            action: "update", 
            name: "persona:update", 
            payload: {data: personaUpdated._hid.toString()},
        });
        
        return  PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(output);
    }


    public async deletePersona(id: string, user: User): Promise<void> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, {});

        const persona = PersonaService.getInstance().getPersonaById(id);
        if (!persona) {
            throw new Error(`Persona with id ${id} does not exist.`);
        }

        await PersonaService.getInstance().deletePersona(id);

        EventLogService.getInstance().emit({
            source: ["persona", persona.name],
            action: "delete",
            name: "persona:delete",
            payload: {data: id},
        });
    }


    public async getPersonaSchema(user: User): Promise<{schema: ISchema}> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = new PersonaSchema();
        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
        };
    }

}

export default PersonaResolver;
