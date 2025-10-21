import type { FastifyInstance } from "fastify";
import ValidationError from "../../../system/schemas/ValidationError.js";
import PermissionError from "../../../system/permissions/PermissionError.js";


export function errorHandling(fastify: FastifyInstance) {
    fastify.setErrorHandler(function (error, request, reply) {
        if (error instanceof ValidationError) {
            reply.status(400).send({
                name: error.name,
                type: error.type,
                path: error.path,
                message: error.message,
                value: error.value,
                schemaName: error.schemaName,
                errorText: error.errorText,
            });
            return;
        }
       
        if (error instanceof PermissionError) {
            reply.status(403).send({
                message: error.message,
            });
            return;
        }

        reply.status(500).send(error);
      });
    
}