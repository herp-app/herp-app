import { FastifyInstance } from "fastify";
import UserService from "../../../system/user/UserService";
import * as Bcrypt from "bcryptjs";
import * as Configs from "../../../serverconfig";
import { addSeconds } from "date-fns";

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
                password: { type: 'string' },
                remember: { type: 'boolean' },
            },
            response: 200,
        },
        handler: async function (request, reply) {
            const body = request.body as {email: string, password: string, remember?: boolean};
            
            const user = await UserService.getInstance().getUserByEmail(body.email);
            if (Bcrypt.compareSync(body.password, user.password)) {

                const accessToken = this.jwt.sign({id: user.id.toString()}, {expiresIn: Configs.getServerConfigs().jwtAccessExpiration,});
                const refreshToken = this.jwt.sign({id: user.id.toString()}, {expiresIn: Configs.getServerConfigs().jwtRefreshExpiration,});

                reply.setCookie('x-refreshToken', refreshToken, {
                    path: '/',
                    secure: false, // send cookie over HTTPS only
                    httpOnly: true,
                    sameSite: true, // alternative CSRF protection
                    expires: body.remember ? addSeconds(new Date(), Configs.getServerConfigs().jwtRefreshExpiration) : undefined,
                  })
                .status(200).send({token: accessToken, refreshToken});

            } else {
                reply.status(401).send({});
            }
        }
    });


    // Logout
    fastify.route({
        method: 'POST',
        url: '/api/users/logout',
        schema: {
            description: 'Logout and clear user data',
            tags: ['users'],
            response: 200,
        },
        handler: async function (request, reply) {
            
            reply.clearCookie('x-refreshToken').send({ message: 'Logged out successfully' });
        }
    });


    // refresh
    fastify.route({
        method: 'POST',
        url: '/api/users/refresh',
        schema: {
            description: 'Get a new accessToken',
            tags: ['users'],
            response: 200,
        },
        handler: async function (request, reply) {
            try {
                await request.jwtVerify({onlyCookie: true});
                const user = await UserService.getInstance().getUserById(request.user["id"]);
                
                const accessToken = this.jwt.sign({id: user.id.toString()}, {expiresIn: Configs.getServerConfigs().jwtAccessExpiration,});

                reply.status(200).send({token: accessToken});
            } catch (err) {
                reply.status(401).send({error: "no valid refresh token"});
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