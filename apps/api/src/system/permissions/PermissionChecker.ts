import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPath } from "../schemas/ISchema.js";
import type { IFilter } from "../filters/Filter.js";
import type { IPermission } from "./Permission.js";
import type { Populate } from "../schemas/Population.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldReferenceMultiple } from "../fields/fields/FieldReferenceMultiple.js";
import BaseCollection from "../fields/BaseCollection.js";
import SchemaService from "../schemas/SchemaService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import Role from "../user/Role.js";
import { isOfType } from "../utils/helper.js";
import Permission from "./Permission.js";
import _ from 'lodash';
import { Query } from "mingo";

export default class PermissionChecker {

    private _permissionToCheck: Permission;
    private _roles: Array<Role>;
    private _relevantPermissionsPerRole: Array<IPermission[]> = [];
    private _access: boolean | undefined = undefined;
    private _fullAccess: boolean | undefined = undefined;


    constructor(permissionToCheck: Permission, roles: Array<Role>) {
        this._permissionToCheck = permissionToCheck;
        this._roles = roles;

        this._getRelevantPermissions();
    }

    get fullAccess() {
        return this._fullAccess;
    }

    /**
     * Fetches all relevant permissions in roles that tackle permissionToCheck
     * @returns 
     */
    private _getRelevantPermissions() {
        for (const [index, role] of this._roles.entries()) {
            this._relevantPermissionsPerRole[index] = [];
            if (!role.permissions) {
                continue;
            }

            for (const p of role.permissions) {
                // special permissions are always relevant
                if (p.schema === "Special") {
                    this._relevantPermissionsPerRole[index].push(p);
                    continue;
                }

                // when relevant
                if (this._permissionToCheck.values.schema.match(new RegExp(p.schema, "g"))) {
                    // Field intersection not match => skip adding to relevant permissions
                    if (this._permissionToCheck.values.fields && p.fields && _.intersection(this._permissionToCheck.values.fields, p.fields).length <= 0) {
                        continue;
                    }
                    
                    
                    if (p.actions.includes("all")) {
                        this._relevantPermissionsPerRole[index].push(p);
                        continue;
                    }

                    // only permissions with all actions are relevant. The permission to check normally have one action so it is almost an include. But in case developers give 2 actions all should match
                    if (_.intersection(this._permissionToCheck.values.actions, p.actions).length === this._permissionToCheck.values.actions.length) {
                        this._relevantPermissionsPerRole[index].push(p);
                        continue;
                    }
                }
            }

            // Sort by schema length
            // Sort by fields length. 
            this._relevantPermissionsPerRole[index]
                .sort((a, b) => {
                    return b.schema.length - a.schema.length;
                })
                .sort((a, b) => {
                    if (a.fields && b.fields) {
                        return a.fields.length - b.fields.length;
                    }
                    return -1;
                })
                .sort((a, b) => {
                    return b.actions.includes("all") ? 1 : -1;
                });
        }

    }


    /**
     * Tells access loose without checking filter permissions on a given content.
     * Use this to get fast information if the roles could have permission or not.
     * To get the real access info use *hasAccessStrict* with content
     */
    public hasAccess(): boolean {
        if (this._access !== undefined) {
            return this._access;
        }


        let fullAccessPerRole: boolean[] = [];
        let accessPerRole: boolean[] = [];

        for (const relevantPermissions of this._relevantPermissionsPerRole) {
            let accessInThisRole = false;
            let fullAccessInThisRole = true;

            for (const p of relevantPermissions) {
                // Admin role special case
                if (p.schema === "Special" && p.fields && p.fields[0] === "admin") {
                    accessInThisRole = true;
                    continue;
                }

                // Match the action
                if (p.type === "allow") {
                    accessInThisRole = true;
                }
                if (p.type === "disallow") {
                    accessInThisRole = true;
                    fullAccessInThisRole = false;

                    if (!p.filter && !p.fields) {
                        accessInThisRole = false;
                    }
                } 
            }

            
            if (accessInThisRole) {
                accessPerRole.push(accessInThisRole);
                fullAccessPerRole.push(fullAccessInThisRole);
            } else {
                accessPerRole.push(false);
                fullAccessPerRole.push(false);
            }
        }

        if (fullAccessPerRole.find(hasAccess => hasAccess)) {
            this._fullAccess = true;
        }
        if (accessPerRole.find(hasAccess => hasAccess)) {
            this._access = true;
        }
        
        return this._access;
    }

    /**
     * Tells access strict based on a given content
     */
    public hasAccessStrict(content: IValues | BaseCollection) {
        const c = isOfType<BaseCollection>(content, "cloneValues") ? content.cloneValues() : content;

        let access = false;

        for (const relevantPermissions of this._relevantPermissionsPerRole) {
            for (const p of relevantPermissions) {
                // Admin role special case
                if (p.schema === "Special" && p.fields && p.fields[0] === "admin") {
                    access = true;
                    return true;
                }

                // Match the action
                if (p.type === "allow") {
                    access = true;
                }
                if (p.type === "disallow" && !p.filter && !p.fields) {
                    access = false;
                }

                // Match the filter if set
                if (p.filter && !p.fields) {
                    const filter = JSON.parse(p.filter) as IFilter["fields"];
                    let filterAltered = filter;
                    if (p.type === "disallow") {
                        // we have to reverse the disallow filter to get only allowed content back.
                        for (const [key, value] of Object.entries(filter)) {
                            filterAltered[key] = {"$not": value};
                        }
                    }

                    let query = new Query(filterAltered);
                    let cursor = query.find([c]);

                    if (cursor.count() === 1) {
                        access = true;
                    } else {
                        access = false;
                    }
                }
            }

            // after each permission was considered. It could be that grant is set to false again.
            if (access) {
                // once granted by a role, other roles cannot deny anymore.
                return true;
            }     
        }

        return false;
    }


    /**
     * Gets all Path of content fields the user has no permission
     * @param permission 
     * @param roles 
     */
    public getNotPermittedFieldPaths(content: IValues | BaseCollection, args?: {populate: Populate}): FieldPath[] {
        const c = isOfType<BaseCollection>(content, "cloneValues") ? content.cloneValues() : content;
        let paths: FieldPath[] = [];

        // Add general disallow from schema when no permission
        for (const relevantPermissions of this._relevantPermissionsPerRole) {
            for (const p of relevantPermissions.filter(per => !per.fields && !per.filter && per.type === "disallow")) {
                const loadedSchema = SchemaService.getInstance().getSchemaGeneric(this._permissionToCheck.values.schema);
                if (loadedSchema && paths.length === 0) {
                    eachFieldDeep(loadedSchema, (fieldPath) => {
                        paths = [...paths, fieldPath];
                    });
                }
            }
        }
        
        // Add disallows from permissions
        for (const relevantPermissions of this._relevantPermissionsPerRole) {
            for (const p of relevantPermissions) {
                if (!p.fields) {
                    continue;
                }

                const pathsToHandle = p.fields.map(field => field.split(".") as FieldPath);

                if (p.type === "disallow" && !p.filter) {
                    paths = [...paths, ...pathsToHandle];
                }

                if (p.type === "allow" && !p.filter) {
                    // remove the complete chain from disallowed paths
                    for (const pathToHandle of pathsToHandle) {
                        let pathsUpwards = [];
                        for (const per of pathToHandle) {
                            pathsUpwards.push(per);
                            paths = _.differenceWith(paths, [pathsUpwards],  _.isEqual);
                        }
                    }
                }

                if (p.filter) {
                    const filter = {fields: JSON.parse(p.filter)} as IFilter;
                    let filterAltered = filter?.fields ? filter.fields : {fields: {}};

                    let query = new Query(filterAltered);
                    let cursor = query.find([c]);
                    const count = cursor.count();
                    if (count === 1 && p.type === "disallow") {
                        paths = [...paths, ...pathsToHandle];
                    }

                    if (count === 1 && p.type === "allow") {
                        for (const pathToHandle of pathsToHandle) {
                            let pathsUpwards = [];
                            for (const per of pathToHandle) {
                                pathsUpwards.push(per);
                                paths = _.differenceWith(paths, [pathsUpwards],  _.isEqual);
                            }
                        }
                    }
                }
            }
        }

        // Handle population
        const schema = SchemaService.getInstance().getSchemaGeneric(this._permissionToCheck.values.schema);
        if (schema) {
            eachFieldDeep(schema, (fieldPath, fieldName, field, schemaPath) => {
                if (
                    isOfType<IFieldReference>(field, "reference") &&
                    field.fieldType === "reference" &&
                    _.has(c, fieldPath)
                ) {
                    // The injected system `tenant` reference is request context, not
                    // user-populated data: a role must NOT need read rights on the
                    // tenants entity to carry (or see) the tenant of its own content.
                    // Stripping it here silently dropped the tenant from creates and
                    // reads of every non-admin role (e.g. app users).
                    if (String(field._hid) === SystemConfigurationService.getInstance().getHid("field", "system", "tenant")) {
                        return;
                    }
                    // A bare hid is an address, not the referenced record's data: whoever may
                    // read the document it sits in may see it, and the gate on following it
                    // (read, execute, open) is checked where it is followed. So an order names
                    // its customer to a role without customer rights, the audit fields name
                    // the author a caller with the createdFields override set deliberately (an
                    // app writing in the asking user's name), and a menu names the workflow it
                    // triggers to a role holding `execute` but no `read` — that last case lost
                    // the hid and left the trigger button dead. A POPULATED reference is a read
                    // of the referenced record and still needs read rights on its type.
                    if (typeof _.get(c, fieldPath) !== "object") {
                        return;
                    }
                    const newPermissionToCheck = this._permissionToCheck.schema.build({...this._permissionToCheck.cloneValues(), schema: field.reference.type, actions: ["read"]}); // Populated content only needs read permission
                    const childChecker = new PermissionChecker(newPermissionToCheck, this._roles);
                    
                    if (!childChecker.hasAccess()) {
                        paths = [...paths, fieldPath];
                        return;
                    }
                    
                    const childContent = _.get(c, fieldPath);
                    if (!isOfType<IValues>(childContent, "_hid")) {
                        // skip further processing if content is not an populated object
                        return;
                    }

                    const childForbiddenPaths = childChecker.getNotPermittedFieldPaths(childContent);
                    paths = [...paths, ...childForbiddenPaths.map(p => [...fieldPath, ...p])];
                }
                
                if (
                    isOfType<IFieldReferenceMultiple>(field, "references") && 
                    field.fieldType === "referenceMultiple" &&
                    _.has(c, fieldPath)
                ) {
                    const childContent = _.get(c, fieldPath);

                    // A referenceMultiple value is an array of references —
                    // bare hid strings until populated, objects once
                    // populated. Derive the referenced TYPE NAME from a hid
                    // ("Entity.123" -> "Entity"); never feed the raw hid into
                    // Permission.schema, which expects a type-name string and
                    // rejects a hid.
                    const firstItem = Array.isArray(childContent) ? childContent[0] : childContent;
                    const referenceHid = isOfType<IValues>(firstItem, "_hid") && firstItem._hid
                        ? firstItem._hid.toString()
                        : (typeof firstItem === "string" ? firstItem : undefined);
                    const referenceType = referenceHid?.split(".")[0];
                    if (!referenceType) {
                        return;
                    }
                    // Same rule as for a single reference: bare hids stay.
                    if (Array.isArray(childContent) && childContent.every((item) => typeof item !== "object")) {
                        return;
                    }

                    const newPermissionToCheck = this._permissionToCheck.schema.build({...this._permissionToCheck.cloneValues(), schema: referenceType});
                    const childChecker = new PermissionChecker(newPermissionToCheck, this._roles);
                    
                    if (!childChecker.hasAccess()) {
                        paths = [...paths, fieldPath];
                        return;
                    }
                    
                    if (!isOfType<IValues>(childContent, "_hid")) {
                        // skip further processing if content is not an populated object
                        return;
                    }

                    const childForbiddenPaths = childChecker.getNotPermittedFieldPaths(childContent);
                    paths = [...paths, ...childForbiddenPaths.map(p => [...fieldPath, ...p])];
                }
            });
        }

        return paths;
    }

    
    /**
     * removes all fields without permission of a given content and returns the leftover values
     * @param content 
     * @returns 
     */
    public applyPermissionOnContent<T extends IValues, U extends BaseCollection>(content: T | U, args?: {populate: Populate}): Partial<T> {
        const c = typeof content.cloneValues === "function" ? content.cloneValues() : content;

        if (!this.hasAccessStrict(content)) {
            return {} as T;
        }

       const pathsToOmit = this.getNotPermittedFieldPaths(c, args);
       return _.omit(c, pathsToOmit.map(p => p.join("."))) as Partial<T>;
    }

    /**
     * removes all fields without permission of a content list and returns the leftover values
     * @param contents 
     * @returns 
     */
    public applyPermissionOnContents<T extends IValues, U extends BaseCollection>(contents: Array<T | U>, args?: {populate: Populate}): Array<Partial<T>> {
        return contents.map(content => this.applyPermissionOnContent<T, U>(content, args));
    }


    /**
     * Returns a filter that can be used for database requests to only get allowed content.
     */
    public getFilter(): IFilter {
        let filter: IFilter = {fields: {}};

        // when fullAccess is not set yet then run hasAccess to set fullAccess
        if (this._fullAccess === undefined) {
            this.hasAccess();
        }
        
        if (this._fullAccess) {
            return filter;
        }

        // Count map to count filter appearance of each role
        let disallowFilter: {[key: string]: number} = {};

        // skip filter creation when a role has no permissions which means forbid everything.

        // create and count filter sets
        for (const permissionsOfRole of this._relevantPermissionsPerRole) {
            let filterPerRole: IFilter[] = [];

            for (const p of permissionsOfRole) {
                let index = 0;
                filterPerRole[index] = {fields: {}};

                if (p.filter && !p.fields) {
                    const f = JSON.parse(p.filter) as IFilter["fields"];

                    if (p.type === "disallow") {
                        // we have to reverse the disallow filter to get only allowed content back.
                        for (const [fieldName, operators] of Object.entries(f)) {

                            for (const [operator, value] of Object.entries(operators)) {
                                if (Array.isArray(value)) {
                                    for (const [valIndex, val] of value.entries()) {
                                        const countKey = `${fieldName}.${operator}.${valIndex}.${val.toString()}`;
                                        if (disallowFilter[countKey]) {
                                            disallowFilter[countKey]++;
                                        } else {
                                            disallowFilter[countKey] = 1;
                                        }
                                    }
                                    continue; 
                                }

                                const countKey = `${fieldName}.${operator}.${value.toString()}`;
                                if (disallowFilter[countKey]) {
                                    disallowFilter[countKey]++;
                                } else {
                                    disallowFilter[countKey] = 1;
                                }
                            }
                        }
                    }
                }
                index++;
            }
        }

        // Go through every count and create a filter
        // only set the disallowFilter when the count is same as role length => this means, every role does forbid the filter
        for (const [filterPath, count] of Object.entries(disallowFilter).filter(([, number]) => number === this._relevantPermissionsPerRole.filter((r) => r.length > 0).length)) {
            const [fieldName, operator, value, multipleValue] = filterPath.split(".");

            // extra dealing with multiple values to create a solid array
            if (multipleValue) {
                if (!_.has(filter.fields, [fieldName, "$not", operator])) {
                    _.set(filter.fields, [fieldName, "$not", operator], []);
                }
                filter.fields[fieldName]["$not"][operator].push(multipleValue);
                continue;
            }

            // all other values handle like this:
            _.set(filter.fields, [fieldName, "$not", operator], value);
        }


        return filter;
    }


}