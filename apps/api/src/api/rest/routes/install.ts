import type { FastifyInstance } from "fastify";
import type { IRole } from "../../../system/user/Role.js";
import type { IUser } from "../../../system/user/User.js";
import UserService from "../../../system/user/UserService.js";
import HerpId from "../../../system/utils/idProvider/IdProvider.js";

export function routeInstall(fastify: FastifyInstance) {

    fastify.route<{Body: {email: string; password: string; username: string; realName: string; }}>({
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
                },
                additionalProperties: false
            },
            response: 200,
        },
        handler: async function (request, reply) {
            const body = request.body;

            // generate initial userid to self reference createdBy fields
            const userId = new HerpId("Content__system__users");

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
                const userRole: IRole = {
                    title: "User",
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
                            "label" : "Nodes",
                            "type" : "allow",
                            "schema" : "Node",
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
                            "label" : "Microservices",
                            "type" : "allow",
                            "schema" : "Microservice",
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
                        }
                        // { id : "workflow::all" },
                    ],
                };

                const createdAdminRole = await UserService.getInstance().createRole(adminRole, userId.toString());
                const createdUserRole = await UserService.getInstance().createRole(userRole, userId.toString());

                // Create the user
                const newUser: IUser = {
                    _hid: userId.toString(),
                    ...body,
                    language: "en",
                    roles: [
                        createdAdminRole.id.toString(),
                        createdUserRole.id.toString(),
                    ],
                };
                
                const result = await UserService.getInstance().createUser(newUser, { creatorUserId: newUser._hid.toString()});
                reply.status(200).send(result.values);
            } catch (e) {
                throw e;
            }

        }
    });
}