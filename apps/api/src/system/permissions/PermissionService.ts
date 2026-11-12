import type { IPermission } from "./Permission.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldHid } from "../fields/fields/FieldHid.js";
import Permission from "./Permission.js";
import _ from 'lodash';
import BaseCollection from "../fields/BaseCollection.js";
import Role from "../user/Role.js";
import SchemaBase from "../schemas/SchemaBase.js";
import Schema from "../schemas/Schema.js";
import SchemaStarter from "../schemas/SchemaStarter.js";
import PermissionSchema from "./PermissionSchema.js";
import ContentSchema from "../content/ContentSchema.js";
import { isOfType } from "../utils/helper.js";
import Menu from "../menu/Menu.js";
import Entity from "../entities/Entity.js";
import Form from "../forms/Form.js";
import View from "../views/View.js";
import BundleService from "../bundles/BundleService.js";
import SchemaService from "../schemas/SchemaService.js";
import PermissionError from "./PermissionError.js";
import PermissionChecker from "./PermissionChecker.js";
import type { IPermissionSubject } from "./PermissionChecker.js";
import Resolver from "../resolver/Resolver.js";
import { isAdministratorGrant } from "herp-types/utils";
import { FIELD_TYPE_ROOT, isHidOfType, typeFamilyOf } from "herp-types";

/**
 * @file The permission service. It registers the permissions of the system and creates them, also
 * from a schema. It checks the permissions of roles and tells if roles belong to an administrator.
 */

/**
 * Service singleton to work with content
 *
 * @class ContentService
 */
class PermissionService {
    private static instance: PermissionService;

    private _permissions: Array<Permission> = [];
    private _schema: PermissionSchema;

    /**
     * Creates an instance of ContentService.
     * @memberof ContentService
     */
    private constructor() {
        // creates Content instances from all available entities
        this._schema = new PermissionSchema();
    }

    public static getInstance(): PermissionService {
        if (!PermissionService.instance) {
            PermissionService.instance = new PermissionService();
        }

        return PermissionService.instance;
    }

    public get schema() {
        return this._schema;
    }


    /**
     * Register a permission to the system. Registered permissions can be choosen from the ui
     *
     * @param {Permission} permission
     * @memberof PermissionService
     */
    public register(permission: Permission) {
        const newPermissions = _.unionWith(this._permissions, [permission], (elem1, elem2) => {
            return elem1.schemaName === elem2.schemaName && _.isEqual(elem1.fields, elem2.fields) && _.isEqual(elem1.actions, elem2.actions);
        });
        this._permissions = newPermissions;
    }


    /**
     * Get all registered permissions.
     *
     * @return {*} 
     * @memberof PermissionService
     */
    public getPermissions() {
        return this._permissions;
    }


    /**
     * creates a permission instance
     *
     * @param {IPermission} permission
     * @return {*} 
     * @memberof PermissionService
     */
    public createPermission(permission: IPermission): Permission {
        const schema = SchemaService.getInstance().getSchema("permission");
        return schema.build(permission);
    }


    /**
     * Generates a permission that needs to meet to work with the given schema and the given actions.
     *
     * @param {SchemaBase} schema the schema the permission is for
     * @param {IPermission["actions"]} actions the actions to perform with the schema
     * @return {*} 
     * @memberof PermissionService
     */
    public createPermissionFromSchema(schema: SchemaBase, actions: IPermission["actions"]): Permission {
        let permissionSchema: IPermission["schema"] = "basecollection";
        let fields: IPermission["fields"] = [];
        let label: IPermission["label"] = "Permission";

        
        // go here through all cases to create the depending permission.
        if (schema instanceof ContentSchema) {
            const bundle = isHidOfType(schema.bundle, "Bundle") ? BundleService.getInstance().getBundleById(schema.bundle) : BundleService.getInstance().getBundleByName(schema.bundle);
            // All contents have same context
            permissionSchema = "content";
            fields = [bundle.name, schema.entity];
            label = `Permission for the Content {{t(${schema.entity})}} of bundle {{t(${bundle.name})}}`;
            return this.createPermission({label, schema: permissionSchema, type: "allow", fields, actions});
        } else if (schema instanceof SchemaStarter && typeFamilyOf(schema.name) === FIELD_TYPE_ROOT) {
            // all fields has same context
            permissionSchema = "field";
            fields = [];
            label = `Permission for the Field {{t(${schema.name})}}`;
            return this.createPermission({label, schema: permissionSchema, type: "allow", fields, actions});
        } else if (schema instanceof Schema) {
            const hidField = schema.getDefinition()._hid;
            if (isOfType<IFieldHid>(hidField, "idType")) {
                permissionSchema = hidField.idType.toLowerCase();
                label = `Permission for {{t(${hidField.idType})}}`;
            }
        }

        return this.createPermission({label, schema: permissionSchema, type: "allow", fields, actions});
    }

    /**
     * Checks permission and throws an error when the permission is not granted.
     * @param permission A Permission instance that represents the needed rights to perform an action.
     * @param roles  A array of all roles to check against the given permission before.
     * @param subject Who the check is made for: own grants (readOwn, updateOwn, deleteOwn) reach their records only, and none without one.
     */
    public checkPermission(permission: Permission, roles: Array<Role>, subject?: IPermissionSubject): PermissionChecker {
        const permissionChecker = new PermissionChecker(permission, roles, subject);
        if (!permissionChecker.hasAccess()) {
            throw new PermissionError(permission);
        }
        return permissionChecker;
    }


    /**
     * Checks permission strict and throws an error when the permission is not granted for all fields.
     * @param permission A Permission instance that represents the needed rights to perform an action.
     * @param roles  A array of all roles to check against the given permission before.
     * @param subject Who the check is made for: own grants (readOwn, updateOwn, deleteOwn) reach their records only, and none without one.
     */
    public checkPermissionStrict(permission: Permission, roles: Array<Role>, content: IValues | BaseCollection, subject?: IPermissionSubject): PermissionChecker {
        const permissionChecker = new PermissionChecker(permission, roles, subject);
        if (!permissionChecker.hasAccessStrict(content)) {
            throw new PermissionError(permission);
        }
        return permissionChecker;
    }


    /**
     * Creates a new permission checker without check the permission
     *
     * @param {Permission} permission A Permission instance that represents the needed rights to perform an action.
     * @param {Array<Role>} roles  A array of all roles to check against the given permission before.
     * @param {IPermissionSubject} [subject] Who the check is made for: own grants (readOwn, updateOwn, deleteOwn) reach their records only, and none without one.
     * @memberof PermissionService
     */
    public permission(permission: Permission, roles: Array<Role>, subject?: IPermissionSubject): PermissionChecker {
        return new PermissionChecker(permission, roles, subject);
    }


    /**
     * Whether the roles make their holder an administrator: one of them holds the administrator
     * grant (`isAdministratorGrant`), an `allow` entry of the `Special` schema whose first field is
     * `admin` — the grant the installation seeds on its Admin role. Matched exactly, so neither
     * another Special entry nor an administrator grant set to `disallow` counts. Use it wherever
     * "is this an administrator" is the question, instead of probing a checker with the admin
     * permission.
     *
     * @param {ReadonlyArray<Role>} roles the roles of the user in question
     * @memberof PermissionService
     */
    public isAdministrator(roles: ReadonlyArray<Role>): boolean {
        return roles.some((role) => (role?.permissions ?? []).some(isAdministratorGrant));
    }


    

    public async menuTargetPermission(menu: Menu, roles: Array<Role>): Promise<Menu | undefined> {
        // extracts the chain of readable content out of every configuration related to display read or delete entity content.
        const chainExtractor = async (link: BaseCollection): Promise<Array<string>> => {
            let chain: Array<string> = [];

            if (link instanceof View || link instanceof Form) {
                const entity = await Resolver.resolve("Entity", link.entity);
                const bundle = BundleService.getInstance().getBundleById(String(entity.bundle));
                chain = [bundle.name, entity.name];
            }

            if (link instanceof Entity) {
                const bundle = BundleService.getInstance().getBundleById(String(link.bundle));
                chain = [bundle.name, link.name];
            }

            return chain;
        };
        let permission: Permission;

        // // Menu Action is a Link
        // if (menu.action.link) {
        //     const link = await menu.action.link.getPopulatedData();
        //     let chain = await chainExtractor(link);
            
        //     permission = this.createPermission({
        //         label: "Update",
        //         context: "content",
        //         chain,
        //         actions: ["read"],
        //     });
        // }

        // // Menu Action is edit
        // if (menu.action.edit) {
        //     const form = await menu.action.edit.getPopulatedData();
        //     const chain = await chainExtractor(form);
        //     permission = this.createPermission({
        //         label: "Update",
        //         context: "content",
        //         chain,
        //         actions: ["update"],
        //     });
        // }

        // if (menu.action.delete) {
        //     const entity = await menu.action.delete.getPopulatedData();
        //     const chain = await chainExtractor(entity);
        //     permission = this.createPermission({
        //         label: "Delete",
        //         context: "content",
        //         chain,
        //         actions: ["delete"],
        //     });
        // }
        const permissionChecker = this.permission(permission, roles);
        if (permission && !permissionChecker.hasAccess()) {
            return undefined;
        }

        return menu;
    }
}

// Singleton export
export default PermissionService;