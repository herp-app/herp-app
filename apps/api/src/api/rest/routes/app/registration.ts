import type { FastifyInstance, FastifyRequest } from 'fastify';
import type User from '../../../../system/user/User.js';
import type { IApp } from '../../../../system/apps/model/App.js';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { withAppError } from './shared.js';

/**
 * @file App route of the registration (`POST /api/apps/register`). The route takes no
 * authentication, but it reads an api key signature when one comes along. An installed app may
 * only register again with its own key (see registerApp).
 */

/**
 * The user whose api key signed a request, or undefined. For the public register route: an app
 * that was never installed has no key and sends no valid signature, which is no reason to refuse
 * it there. A failed check leaves no user on the request (the key lookup sets it before the
 * signature is checked).
 */
async function signedBy(request: FastifyRequest): Promise<User | undefined> {
    if (!/^Signature\s/i.test(request.headers.authorization ?? '')) {
        return undefined;
    }
    try {
        await request.apiKeyVerify();
        return request.User;
    } catch {
        Reflect.deleteProperty(request, 'User');
        return undefined;
    }
}

export function routeAppRegistration(fastify: FastifyInstance) {
    fastify.route({
        method: 'POST',
        url: '/api/apps/register',
        schema: {
            description: 'Registers a new app',
            tags: ['apps'],
            response: 200,
        },
        handler: async function (request, reply) {
            // A refused registration (a name another app holds, say) is the author's to fix:
            // answered with the reason, not as an unknown server error.
            await withAppError(reply, async () => {
                const apps = await AppResolver.getInstance().registerApp({...request.body as IApp, type: "app"}, await signedBy(request));
                reply.status(200).send(apps);
            });
        },
    });
}
