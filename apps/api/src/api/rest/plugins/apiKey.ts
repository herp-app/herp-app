import type { FastifyInstance } from "fastify";
import FastifyApiKey from "fastify-api-key";
import UserService from "../../../system/user/UserService.js";

const apiKeys = new Map();  
apiKeys.set('123456789', 'secret1');
apiKeys.set('987654321', 'secret2'); 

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
          done();
        }).catch(err => {
          done(err);
        });
        
        
      });
}