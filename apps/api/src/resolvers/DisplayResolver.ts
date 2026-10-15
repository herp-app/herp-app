import type { IDisplay } from "../system/displays/Display.js";
import LabelService from "../system/labels/LabelService.js";
import type { IEntity } from "../system/entities/Entity.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import Display from "../system/displays/Display.js";
import DisplayService from "../system/displays/DisplayService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import SchemaService from "../system/schemas/SchemaService.js";
import FilterService from "../system/filters/FilterService.js";
import Resolver from "../system/resolver/Resolver.js";
import DisplaySchema from "../system/displays/DisplaySchema.js";
import PermissionError from "../system/permissions/PermissionError.js";
import { userHasEntityContentAccess } from "../system/permissions/entityConfigAccess.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Display",
    type: "allow",
    schema: `Display`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Display",
    type: "allow",
    schema: `Display`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Display",
    type: "allow",
    schema: `Display`,
    actions: ["create"],
});


/**
 * Service singleton to work with displays
 *
 * @class DisplayService
 */
class DisplayResolver {
    private static instance: DisplayResolver;
    
    /**
     * Creates an instance of DisplayService.
     * @memberof DisplayService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): DisplayResolver {
        if (!DisplayResolver.instance) {
            DisplayResolver.instance = new DisplayResolver();
        }

        return DisplayResolver.instance;
    }


    private async _populate (props: {data: Display}): Promise<IDisplay> {
        const {data} = props;

        // Top-level populate: shallow (matches FormResolver). Going deep here triggers a
        // ValidationError on Field__multiple's defaultInputWidget — widgets must be populated
        // separately via populateSchemaWidgets.
        let output: IDisplay = await populateByLevel({data, maxLevel: 3, exclude: [["bundle"]]}) as IDisplay;

        // Populate entity. `noFieldWidgets: true` skips widget refs in the field tree so the
        // generic populate doesn't try to validate them; populateSchemaWidgets resolves them
        // properly on the field schemas afterwards.
        const entity = await Resolver.resolve("Entity", data.entity);
        const completePopulatedEntity = await populateByLevel({data: entity, exclude: [["bundle"]], noFieldWidgets: true}) as IEntity;
        (completePopulatedEntity as any).fields = await populateSchemaWidgets(completePopulatedEntity.fields as unknown as ISchema);
        output.entity = completePopulatedEntity;

        // Populate Layouts. Newly-created displays may have no layouts yet — guard the loop
        // so the populate doesn't throw on undefined.
        if (Array.isArray(data.layouts)) {
            for (const [index, layout] of data.layouts.entries()) {
                const link = await Resolver.resolve("Layout", layout.layout as string);
                output.layouts[index].layout = link.cloneValues();
            }
        }

        return output;
    }

    /**
     * Returns all Displays for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Display>>}
     * @memberof DisplayResolver
     */
    public async getDisplays(args: {
        user: User;
        filter?: IFilter<IDisplay>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IDisplay>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("display");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const displays = DisplayService.getInstance().getDisplays({skip, limit, sort, filter});

        // Populate. Skip displays whose entity the user has no read right on, so
        // a list read cannot leak the field structure of configs for entities
        // they cannot see.
        const populatedDisplays: Array<IDisplay> = [];
        for (const item of displays.data) {
            if (item.entity && !userHasEntityContentAccess(item.entity, roles, ["read"], subjectOf(user))) {
                continue;
            }
            if (item.entity) { // can be undefined due to forbidden permissions - if so the compact below will kick out the item.
                populatedDisplays.push(await this._populate({data: item}));
                continue;
            }
            // add items unpopulated
            populatedDisplays.push(item.cloneValues());
        }

        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(populatedDisplays), displays.data),
            length: populatedDisplays.length,
        };
    }


    /**
     * Returns a specific Display by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Display>}
     * @memberof DisplayResolver
     */
    public async getDisplayById(id: string, user: User): Promise<Partial<IDisplay>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const display = DisplayService.getInstance().getDisplayById(id);
        let output: IDisplay;

        if (display) {
            // Reading a display's fields requires read on its entity's content.
            if (display.entity && !userHasEntityContentAccess(display.entity, roles, ["read"], subjectOf(user))) {
                throw new PermissionError(permissionRead);
            }
            if (display.entity) {
                output =  await this._populate({data: display});
            } else {
                output = display.cloneValues();
            }
        }

        return output ? LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(output), display) : undefined;
    }


    /**
     * Creates a Display with user context
     *
     * @param {IDisplay} display
     * @param {User} user
     * @return {*}  {Promise<Display>}
     * @memberof DisplayResolver
     */
    public async createDisplay(display: IDisplay, user: User, source: string = 'system'): Promise<Partial<IDisplay>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, display);

        const schema = SchemaService.getInstance().getSchema("display");
        const displayToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(display) as IDisplay,
            type: "display",
            _hid: undefined,
        });
        const displayCreated = await DisplayService.getInstance().createDisplay(displayToCreate.values as IDisplay, source);
        const populated =  await this._populate({data: displayCreated});
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }

    /**
     * Update a Display with user context
     *
     * @param {IDisplay} display
     * @param {User} user
     * @return {*}  {Promise<Display>}
     * @memberof DisplayResolver
     */
    public async updateDisplay(id: string, display: Partial<IDisplay>, user: User, source: string = 'system'): Promise<Partial<IDisplay>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, display);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(display);

        // One build only, in the service, against the stored display: a second build over an already
        // complete dataset would resurrect keys the update cleared with `null` (see FormResolver).
        const displayUpdated = await DisplayService.getInstance().updateDisplay(id, toUpdateWithPermission as IDisplay, source);

        const populated = await this._populate({data: displayUpdated});
        return  PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }


    /**
     * Returns the Display schema (with widgets populated) so the create form can render its fields.
     * Mirrors `FormResolver.getFormSchema`.
     */
    public async getDisplaySchema(_user: User): Promise<{schema: ISchema}> {
        const schema = new DisplaySchema();
        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
        };
    }

}

export default DisplayResolver;
