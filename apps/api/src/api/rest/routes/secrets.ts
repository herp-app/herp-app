import type { FastifyInstance } from "fastify";
import SecretResolver from "../../../resolvers/SecretResolver.js";

/**
 * @file The secret store on the REST surface: an app reads the value of a secret of its own
 * records (`POST /api/secrets/reveal`), the System Manager reads the keyring's state
 * (`GET /api/system/secrets`) and administrators take and confirm the recovery kit
 * (`POST /api/system/secrets/recovery-kit[/confirm]`). Permissions and the app's identity are
 * checked in SecretResolver.
 */

interface RevealBody {
    owner: string;
    path: Array<string>;
}

export function routeSecrets(fastify: FastifyInstance) {
    // POST, so neither owner nor path lands in an access log, and the answer is never cached.
    fastify.route<{ Body: RevealBody }>({
        method: "POST",
        url: "/api/secrets/reveal",
        schema: {
            description: "The value of a secret field of a record, for the installed app that owns the record's entity, authenticated by its own api key.",
            tags: ["secrets"],
            response: 200,
            security: [{ Authorization: [] }],
            body: {
                type: "object",
                properties: {
                    owner: { type: "string", minLength: 1 },
                    path: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1 },
                },
                required: ["owner", "path"],
                additionalProperties: false,
            },
        },
        handler: async function (request, reply) {
            reply.header("cache-control", "no-store");
            const result = await SecretResolver.getInstance().reveal({
                user: request.User,
                credential: request.credential,
                owner: request.body.owner,
                path: request.body.path,
            });
            if ("refused" in result) {
                // As the app settings route: an app no longer installed holds a key that should
                // not exist (401); anyone else, or another app's record, is forbidden (403).
                return reply.status(result.refused === "notInstalled" ? 401 : 403).send({ reason: result.refused, readableOnUi: false });
            }
            reply.status(200).send(result);
        },
    });

    fastify.route({
        method: "GET",
        url: "/api/system/secrets",
        schema: {
            description: "The state of the secret keyring and of its recovery kit",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
        },
        handler: async function (request, reply) {
            reply.status(200).send(await SecretResolver.getInstance().status(request.User));
        },
    });

    fastify.route({
        method: "POST",
        url: "/api/system/secrets/recovery-kit",
        schema: {
            description: "The secret recovery kit (the keyring file), for administrators, until it is confirmed as kept safe",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
        },
        handler: async function (request, reply) {
            reply.header("cache-control", "no-store");
            reply.status(200).send(await SecretResolver.getInstance().recoveryKit(request.User));
        },
    });

    fastify.route({
        method: "POST",
        url: "/api/system/secrets/recovery-kit/confirm",
        schema: {
            description: "Confirms that the secret recovery kit is kept safe; administrators only",
            tags: ["system"],
            response: 200,
            security: [{ Authorization: [] }],
        },
        handler: async function (request, reply) {
            reply.status(200).send(await SecretResolver.getInstance().confirmRecovery(request.User));
        },
    });
}
