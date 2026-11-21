import type { FastifyInstance } from "fastify";
import FastifyApiKey from "fastify-api-key";
import UserService from "../../../system/user/UserService.js";

/**
 * @file API-key authentication (`fastify-api-key`, `Signature` scheme): resolves the key's secret
 * and user through `UserService.getApiKeyData` and marks the request's credential as `apiKey`, so
 * resolvers can refuse api keys for actions reserved to interactive sessions, such as minting a
 * phone pairing token.
 */

export function pluginApiKey(fastify: FastifyInstance) {
  
    //@ts-ignore
    fastify.register(FastifyApiKey, {
        getSecret: (request, keyId, callback) => {

            UserService.getInstance().getApiKeyData({keyId}).then(data => {
                if (data) {
                    request.User = data.user;
                    callback(null, data.secret);
                } else {
                    callback(new Error("Unauthenticated"), null);
                }
            }). catch(err => {
                callback(err, null);
            });
        },
        
    });

    fastify.decorate('apiKey', function (request, reply, done) {  
        request.apiKeyVerify().then((key) => {
            request.credential = { kind: "apiKey" };
            done();
        }).catch(err => {
            done(err);
        });
        
        
    });
}