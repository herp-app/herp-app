import type { FastifyInstance } from "fastify";
import type { IRole } from "../../../system/user/Role.js";
import type { IUser } from "../../../system/user/User.js";
import type { OwnAction } from "herp-types/utils";
import { DEFAULT_USER_ROLE_HID, DEFAULT_USER_ROLE_TITLE } from "herp-types";
import UserService from "../../../system/user/UserService.js";
import HerpId from "../../../system/utils/idProvider/IdProvider.js";
import DataError from "../../../system/systemLogMessages/DataError.js";
import TranslationResolver from "../../../resolvers/TranslationResolver.js";
import ContentService from "../../../system/content/ContentService.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import TenantResolver from "../../../resolvers/TenantResolver.js";

/**
 * @file The routes of the first installation of an instance: whether it is installed, the languages
 * to pick from, and the install itself, which creates the default tenant, the admin role, the
 * default user role (under the hid every instance shares, DEFAULT_USER_ROLE_HID) and the first user.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

async function isInstalled(): Promise<boolean> {
    const userSchema = ContentService.getInstance().getContentSchemaByName("system", "users");
    const count = await MongoAdapter.getInstance().countDocuments("system__users", userSchema);
    return count > 0;
}

export function routeInstall(fastify: FastifyInstance) {

    // Public: report installation state for the install UI to decide what to render.
    fastify.route({
        method: 'GET',
        url: '/api/install',
        schema: {
            tags: ['install'],
            response: 200,
        },
        handler: async function (_request, reply) {
            reply.status(200).send({ installed: await isInstalled() });
        },
    });

    // Public: list available languages for the install form's language picker.
    fastify.route({
        method: 'GET',
        url: '/api/install/languages',
        schema: {
            tags: ['install'],
            response: 200,
        },
        handler: async function (_request, reply) {
            reply.status(200).send(TranslationResolver.getInstance().getLanguages());
        },
    });

    // Public: translations for a single language so the install form can localize itself.
    fastify.route<{ Params: { language: string } }>({
        method: 'GET',
        url: '/api/install/translations/:language',
        schema: {
            tags: ['install'],
            response: 200,
            params: {
                type: 'object',
                properties: { language: { type: 'string' } },
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            const translation = TranslationResolver.getInstance().getTranslations(request.params.language);
            reply.status(200).send(translation.values);
        },
    });

    fastify.route<{Body: {email: string; password: string; username: string; realName: string; language?: string; tenantTitle?: string; tenantTimezone?: string; tenantBaseCurrency?: string; }}>({
        method: 'POST',
        url: '/api/install',
        schema: {
            tags: ['install'],
            body: {
                type: 'object',
                properties: {
                    username: { type: 'string' },
                    realName: { type: 'string'},
                    email: { type: 'string' },
                    password: { type: 'string'},
                    language: { type: 'string'},
                    // Step 2 — the initial tenant. Optional so older clients still install
                    // with the defaults below.
                    tenantTitle: { type: 'string' },
                    tenantTimezone: { type: 'string' },
                    tenantBaseCurrency: { type: 'string' },
                },
                additionalProperties: false
            },
            response: 200,
        },
        handler: async function (request, reply) {
            if (await isInstalled()) {
                throw new DataError({
                    message: "System is already installed",
                    readableOnUi: true,
                    variant: "warning",
                });
            }
            const body = request.body;

            // generate initial userid to self reference createdBy fields
            const userId = new HerpId("Content__system__users");
            // pre-generate tenant id so the admin user can already reference it
            const tenantId = new HerpId("Content__system__tenants");

            // Create the default tenant. The admin user is forward-referenced
            // as creator/updater (same pattern that roles use for createdBy=userId).
            const now = new Date();
            const tenantSchema = ContentService.getInstance().getContentSchemaByName(SYSTEM_BUNDLE, "tenants");
            const newTenant = tenantSchema.build({
                _hid: tenantId.toString(),
                name: "default",
                title: body.tenantTitle ?? "Default",
                timezone: body.tenantTimezone ?? "Europe/Berlin",
                language: body.language ?? "en",
                baseCurrency: body.tenantBaseCurrency ?? "EUR",
                createdBy: userId.toString(),
                createdAt: now,
                updatedBy: userId.toString(),
                updatedAt: now,
            });
            await ContentService.getInstance().create(newTenant);
            // A system-layer write: no content event, so drop the cached tenants by hand.
            TenantResolver.getInstance().resetCache();

            try {
                // Create admin role
                const adminRole: IRole = {
                    title: "Admin",
                    type: "system",
                    permissions: [
                        {
                            "label" : "Admin",
                            "type" : "allow",
                            "schema" : "Special",
                            "actions" : [
                                "all"
                            ],
                            "fields": ["admin"]
                        },
                    ],
                };

                // Create user role
                // The default user role has the same hid on every instance: apps grant their users
                // access through it (userRolePermissions), and nobody deletes it.
                const userRole: IRole = {
                    _hid: DEFAULT_USER_ROLE_HID,
                    title: DEFAULT_USER_ROLE_TITLE,
                    type: "system",
                    permissions: [
                        {
                            "label" : "Bundles",
                            "type" : "allow",
                            "schema" : "Bundle",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Entities",
                            "type" : "allow",
                            "schema" : "Entity",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Content",
                            "type" : "allow",
                            "schema" : "Content",
                            "actions" : [
                                "all"
                            ]
                        },
                        // Users read the whole directory and edit their own profile only. These
                        // entries narrow `Content: all` on users: the permission checker reads an
                        // entry holding `all` first and lets the later, more specific one decide, so
                        // the own grant decides updates, and creating or deleting users takes a role
                        // of its own (an identity manager's). No `update` in the deny: read after
                        // the own grant, it would take the own profile back too.
                        {
                            "label" : "Users",
                            "type" : "allow",
                            "schema" : "Content__system__users",
                            "actions" : [
                                "read",
                                "updateOwn" satisfies OwnAction
                            ]
                        },
                        {
                            "label" : "Users: no create or delete",
                            "type" : "disallow",
                            "schema" : "Content__system__users",
                            "actions" : [
                                "create",
                                "delete"
                            ]
                        },
                        {
                            "label" : "Fields",
                            "type" : "allow",
                            "schema" : "Field",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Menus",
                            "type" : "allow",
                            "schema" : "Menu",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Layouts",
                            "type" : "allow",
                            "schema" : "Layout",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Forms",
                            "type" : "allow",
                            "schema" : "Form",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Form Collaboration",
                            "type" : "allow",
                            "schema" : "FormCollaboration",
                            "actions" : [
                                "all"
                            ]
                        },
                        {
                            "label" : "Views",
                            "type" : "allow",
                            "schema" : "View",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Apps",
                            "type" : "allow",
                            "schema" : "App",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Field Widgets",
                            "type" : "allow",
                            "schema" : "FieldWidget",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Field Widget Types",
                            "type" : "allow",
                            "schema" : "FieldWidgetType",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Displays",
                            "type" : "allow",
                            "schema" : "Display",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Layout Embedded",
                            "type" : "allow",
                            "schema" : "LayoutEmbedded",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Personas",
                            "type" : "allow",
                            "schema" : "Persona",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Dashboards",
                            "type" : "allow",
                            "schema" : "Dashboard",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Timelines",
                            "type" : "allow",
                            "schema" : "Timeline",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Comments",
                            "type" : "allow",
                            "schema" : "Comment",
                            "actions" : [
                                "read",
                                "create"
                            ]
                        },
                        {
                            "label" : "Versions",
                            "type" : "allow",
                            "schema" : "Version",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Notifications",
                            "type" : "allow",
                            "schema" : "Notification",
                            "actions" : [
                                "read",
                                "update",
                                "delete"
                            ]
                        },
                        // Working with files is everyday territory — full
                        // Asset CRUD. AssetType *administration* (create/update/
                        // delete) stays admin-only, but everyone may READ asset
                        // types so the type label ("Image"/"Document") renders
                        // on asset displays, browsers and filters.
                        {
                            "label" : "Assets",
                            "type" : "allow",
                            "schema" : "Asset",
                            "actions" : [
                                "read",
                                "create",
                                "update",
                                "delete"
                            ]
                        },
                        // The RECORD side of those same files. AssetResolver gates the
                        // bytes through the `Asset` permission above and then writes the
                        // Asset record through ContentResolver, which enforces the content
                        // permission of system__assets. Both gates have to be open: without
                        // this one, `Asset` alone is inert for everyone but an admin, and
                        // uploading, renaming or deleting a file fails at the record.
                        {
                            "label" : "Asset records",
                            "type" : "allow",
                            "schema" : "Content__system__assets",
                            "actions" : [
                                "read",
                                "create",
                                "update",
                                "delete"
                            ]
                        },
                        // Naming a new colour while entering data is everyday work;
                        // renaming or retiring terms everybody else already uses is
                        // not, so `manage` stays with administrators.
                        {
                            "label" : "Extend vocabularies",
                            "type" : "allow",
                            "schema" : "Vocabulary",
                            "actions" : [
                                "extend"
                            ]
                        },
                        // The reference picker in a vocabulary field's configuration
                        // lists the vocabulary records, so authoring an attribute
                        // needs READ here. Write access stays with administrators:
                        // adding a term goes through the `extend` permission above,
                        // which the resolver checks and then writes system-side.
                        {
                            "label" : "Vocabulary records",
                            "type" : "allow",
                            "schema" : "Content__system__vocabularies",
                            "actions" : [
                                "read"
                            ]
                        },
                        {
                            "label" : "Asset types",
                            "type" : "allow",
                            "schema" : "AssetType",
                            "actions" : [
                                "read"
                            ]
                        }
                    ],
                };

                const createdAdminRole = await UserService.getInstance().createRole(adminRole, userId.toString());
                const createdUserRole = await UserService.getInstance().createRole(userRole, userId.toString());

                // Create the user
                const newUser: IUser = {
                    _hid: userId.toString(),
                    ...body,
                    language: body.language ?? "en",
                    roles: [
                        createdAdminRole.id.toString(),
                        createdUserRole.id.toString(),
                    ],
                    userType: ["human"],
                    tenant: tenantId.toString(),
                };
                
                const result = await UserService.getInstance().createUser(newUser, { creatorUserId: newUser._hid.toString()});
                reply.status(200).send(result.values);
            } catch (e) {
                throw e;
            }

        }
    });
}