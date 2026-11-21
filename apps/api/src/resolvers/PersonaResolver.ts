import type { IPersona } from "../system/personas/Persona.js";
import LabelService from "../system/labels/LabelService.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import Persona from "../system/personas/Persona.js";
import PersonaSchema from "../system/personas/PersonaSchema.js";
import PersonaService from "../system/personas/PersonaService.js";
import { SETUP_PERSONA_HID } from "herp-types";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import { SystemMenusHid } from "../system/personas/PersonaSystemConfigurations.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FilterService from "../system/filters/FilterService.js";
import Resolver from "../system/resolver/Resolver.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";
import type Role from "../system/user/Role.js";

/**
 * @file Resolver of personas: lists, reads, creates, updates and deletes personas and serves their
 * schema, behind the Persona permissions. It owns the admin area switch (the `Special` flag
 * `ui, adminArea`, registered in the role editor's shape and the flat shape): the admin-only personas show only for an administrator or a holder of this
 * flag, in the list and by id. The MenuResolver gates the admin root menu with the same switch.
 * What a user reads, its `_label` included, goes through the user's read mask. The primary menu is
 * populated, and a populated menu keeps its workflow arm's target as a bare hid
 * (MENU_POPULATE_EXCLUSIONS). An update hands a description the designer cleared on to
 * PersonaService as null, so the yml loses it.
 */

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
 * The admin area switch in the role editor's shape. The first field is never "admin", because an
 * entry with "admin" as its first field is read as the administrator grant. It is seeded on no
 * role: an administrator hands it out by hand.
 */
const permissionAdminArea = PermissionService.getInstance().createPermission({
    label: "Open the admin area",
    type: "allow",
    schema: "Special",
    fields: ["ui", "adminArea"],
    actions: ["read"],
});

/**
 * The same switch in the flat shape the checker reads, and the shape app manifests declare. It is
 * registered too, the same as for content.createdFields. The flag is covered by the `Special`
 * entry with the fields `ui, adminArea`, by the flat literal `Special__ui__adminArea`, by a broader
 * plain entry such as `Special__ui` or a pattern entry such as `.*`, and by an allowed
 * administrator grant. A `disallow` on the flag denies it.
 */
const ADMIN_AREA_FLAG = "Special__ui__adminArea";
const permissionAdminAreaCheck = PermissionService.getInstance().createPermission({
    label: "Open the admin area",
    type: "allow",
    schema: ADMIN_AREA_FLAG,
    actions: ["read"],
});

/**
 * Whether the roles may open the admin area: the user is an administrator or holds the admin
 * area flag. It never throws. The PersonaResolver uses it for the admin-only personas and the
 * MenuResolver for the admin root menu.
 */
export function mayOpenAdminArea(roles: Array<Role>): boolean {
    const permissionService = PermissionService.getInstance();
    return permissionService.isAdministrator(roles) || permissionService.permission(permissionAdminAreaCheck, roles).hasAccess() === true;
}


/**
 * Service singleton to work with personas
 *
 * @class PersonaService
 */
/**
 * The two personas that belong to the admin: Administration runs the installation, Setup is where
 * apps dock what an admin sets up (templates, stationery, carriers). Both are hidden from everyone
 * else — an empty persona in the switcher is worse than none, and what hangs below them is admin
 * work either way.
 */
export function isAdminOnlyPersona(hid: string): boolean {
    return hid === SystemMenusHid.Admin || hid === SETUP_PERSONA_HID;
}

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
        permissionService.register(permissionAdminArea);
        permissionService.register(permissionAdminAreaCheck);
    }

    public static getInstance(): PersonaResolver {
        if (!PersonaResolver.instance) {
            PersonaResolver.instance = new PersonaResolver();
        }

        return PersonaResolver.instance;
    }


    private async _populatePrimaryMenu (props: {data: Persona}): Promise<IPersona> {
        const {data} = props;

        let output: IPersona = await populateByLevel({maxLevel: 1, data, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS}) as IPersona;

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
        // The admin-only personas are for administrators and holders of the admin area flag.
        const adminArea = mayOpenAdminArea(roles);
        const data: Array<IPersona> = [];
        for (const item of personas.data) {
            // Strip off admin persona when the user may not open the admin area
            if (isAdminOnlyPersona(item._hid.toString()) && !adminArea) {
                continue;
            }
            
            data.push(item.cloneValues());
        }
        
        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(data), personas.data, (values) => permissionReadChecker.applyPermissionOnContent(values)),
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

        // An admin-only persona is not there for a user who may not open the admin area,
        // the same as in the list.
        if (isAdminOnlyPersona(persona._hid.toString()) && !mayOpenAdminArea(roles)) {
            return undefined;
        }

        return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(persona), persona, (values) => permissionReadChecker.applyPermissionOnContent(values));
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
        // The build drops a description the designer cleared, and the service's build would take the
        // stored one back: it travels on as null, so the yml loses it.
        const cleared = ConfigTypeRegistry.getInstance().clearedValues("persona", toUpdateWithPermission);

        // // perform the update and getting the complete data without handling permission back
        const personaUpdated = await PersonaService.getInstance().updatePersona(id, { ...personaUpdateData.values, ...cleared } as IPersona);

        const output = await this._populatePrimaryMenu({data: personaUpdated});

        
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
