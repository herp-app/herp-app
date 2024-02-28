import { FastifyInstance } from "fastify";
import UserService from "../../../system/user/UserService";
import * as Bcrypt from "bcryptjs";
import PermissionService from "../../../system/permissions/PermissionService";
import Permission from "../../../system/permissions/Permission";

export function routeUsers(fastify: FastifyInstance) {


    // Login
    fastify.route({
        method: 'POST',
        url: '/api/users/login',
        schema: {
            description: 'Get own user data',
            tags: ['users'],
            body: {
                email: { type: 'string' },
                password: { type: 'string' }
            },
            response: 200,
        },
        handler: async function (request, reply) {
            const body = request.body as {email: string, password: string};
            
            const user = await UserService.getInstance().getUserByEmail(body.email);
            if (Bcrypt.compareSync(body.password, user.password)) {

                const token = this.jwt.sign({id: user.id.toString()});

                reply.status(200).send({token});

            } else {
                reply.status(401).send({});
            }
        }
    });

    // User Info
    fastify.route({
        method: 'GET',
        url: '/api/users/info',
        schema: {
            description: 'Get own user data',
            tags: ['users'],
            response: 200,
            security: [
                {
                  "Authorization": []
                }
              ]
        },
        
        handler: async function (request, reply) {
            reply.status(200).send({
                user: request.User.getValuesSave(),
                // @todo FETCH ADMIN MODE HERE
                adminMode: true,
            });
        }
    });
}