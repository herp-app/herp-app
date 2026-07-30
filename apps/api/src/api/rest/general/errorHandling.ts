import type { FastifyInstance } from "fastify";
import ValidationError from "../../../system/schemas/ValidationError.js";
import PermissionError from "../../../system/permissions/PermissionError.js";
import DataError from "../../../system/systemLogMessages/DataError.js";
import AdministrationError from "../../../system/systemLogMessages/AdministrationError.js";
import NotFoundError from "../../../system/systemLogMessages/NotFoundError.js";
import SystemLogMessageError from "../../../system/systemLogMessages/SystemLogMessageError.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";


export function errorHandling(fastify: FastifyInstance) {
    fastify.setErrorHandler(function (error, request, reply) {
        // A not-found is a normal client condition (e.g. a dangling reference to
        // a deleted record) — return 404 and do NOT log it as a server error.
        if (error instanceof NotFoundError) {
            reply.status(404).send({
                message: error.message,
                readableOnUi: error.readableOnUi,
                category: error.category,
                variant: error.variant,
            });
            return;
        }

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

        // Preserve 4xx status codes from framework errors (fastify-jwt, validation, etc.)
        // so clients can react correctly (e.g. a 401 triggers token refresh on the embedded service client).
        const fwErr = error as { statusCode?: number; message?: string };
        if (typeof fwErr.statusCode === "number" && fwErr.statusCode >= 400 && fwErr.statusCode < 500) {
            reply.status(fwErr.statusCode).send({
                message: fwErr.message ?? "Request rejected",
                readableOnUi: false,
                category: "administration",
                variant: "warning",
            });
            return;
        }

        // Unknown errors - don't expose details, but DO surface a sanitized message: the client
        // interceptor now respects readableOnUi across all statuses, so a genuine crash must be
        // marked readable here or the user would be left staring at a silently-broken UI.
        reply.status(500).send({
            message: "An internal server error occurred",
            readableOnUi: true,
            category: "administration",
            variant: "error",
        });
      });

}
