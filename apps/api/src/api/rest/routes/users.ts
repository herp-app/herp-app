import type { FastifyInstance } from "fastify";
import UserService from "../../../system/user/UserService.js";
import Bcrypt from "bcryptjs";
import * as Configs from "../../../serverconfig/index.js";
import { addSeconds } from "date-fns";

export function routeUsers(fastify: FastifyInstance) {


    // Login
    fastify.route<{Body: {email: string, password: string, remember?: boolean, deviceName?: string, deviceId?: string}}>({
        method: 'POST',
        url: '/api/users/login',
        schema: {
            description: 'Get own user data',
            tags: ['users'],
            body: {
                type: 'object',
                properties: {
                    email: { type: 'string' },
                    password: { type: 'string' },
                    remember: { type: 'boolean' },
                    deviceName: { type: 'string' },
                },
                additionalProperties: false
            },
            response: 200,
        },
        handler: async function (request, reply) {
            const body = request.body;

            // Resolve user, but never leak whether the email exists — both unknown email
            // and wrong password collapse into the same generic 401.
            let user;
            try {
                user = await UserService.getInstance().getUserByEmail(body.email);
            } catch {
                return reply.status(401).send({});
            }

            if (Bcrypt.compareSync(body.password, user.password)) {
                const tokens = await UserService.getInstance().loginAccessToken({
                    user,
                    deviceName: body.deviceName,
                    remember: body.remember,
                });

                reply.setCookie('x-refreshToken', tokens.refreshToken, {
                    path: '/',
                    secure: false, // send cookie over HTTPS only
                    httpOnly: true,
                    sameSite: true, // alternative CSRF protection
                    expires: body.remember ? addSeconds(new Date(), Configs.getServerConfigs().jwtRefreshExpiration) : undefined,
                  })
                .status(200).send({token: tokens.accessToken, refreshToken: tokens.refreshToken});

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
            try {
                await request.jwtVerify({onlyCookie: true});
                const user = await UserService.getInstance().getUserById(request.user["id"]);
                setTimeout(async () => {
                    await UserService.getInstance().logoutRefreshToken({refreshToken: request.cookies["x-refreshToken"], user});
                }, 1000);
            } catch (e) {}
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
                const newTokens = await UserService.getInstance().refreshAccessToken({refreshToken: request.cookies["x-refreshToken"], user});

                reply.status(200).send({token: newTokens.accessToken});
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
            });
        }
    });
}