import type { FastifyInstance } from "fastify";
import ValidationError from "../../../system/schemas/ValidationError.js";
import PermissionError from "../../../system/permissions/PermissionError.js";
import DataError from "../../../system/systemLogMessages/DataError.js";
import AdministrationError from "../../../system/systemLogMessages/AdministrationError.js";
import SystemLogMessageError from "../../../system/systemLogMessages/SystemLogMessageError.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";


export function errorHandling(fastify: FastifyInstance) {
    fastify.setErrorHandler(function (error, request, reply) {
        // Log all errors through SystemLogMessageService
        if (error instanceof SystemLogMessageError) {
            SystemLogMessageService.getInstance().logFromError(error);
        } else {
            SystemLogMessageService.getInstance().logFromUnknownError(error);
        }

        if (error instanceof ValidationError) {
            reply.status(400).send({
                name: error.name,
                type: error.type,
                path: error.path,
                message: error.message,
                value: error.value,
                schemaName: error.schemaName,
                errorText: error.errorText,
                readableOnUi: error.readableOnUi,
                category: error.category,
                variant: error.variant,
            });
            return;
        }

        if (error instanceof PermissionError) {
            reply.status(403).send({
                message: error.message,
                readableOnUi: error.readableOnUi,
                category: error.category,
                variant: error.variant,
            });
            return;
        }

        if (error instanceof DataError) {
            reply.status(409).send({
                message: error.message,
                readableOnUi: error.readableOnUi,
                category: error.category,
                variant: error.variant,
            });
            return;
        }

        if (error instanceof AdministrationError) {
            reply.status(500).send({
                message: error.message,
                readableOnUi: error.readableOnUi,
                category: error.category,
                variant: error.variant,
            });
            return;
        }

        // Unknown errors - don't expose details to client
        reply.status(500).send({
            message: "An internal server error occurred",
            readableOnUi: false,
            category: "administration",
            variant: "error",
        });
      });

}
