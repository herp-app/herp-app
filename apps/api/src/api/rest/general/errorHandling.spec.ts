import { jest } from '@jest/globals';
import ValidationError, { ValidationErrorType } from "../../../system/schemas/ValidationError.js";
import PermissionError from "../../../system/permissions/PermissionError.js";
import DataError from "../../../system/systemLogMessages/DataError.js";
import AdministrationError from "../../../system/systemLogMessages/AdministrationError.js";
import NotFoundError from "../../../system/systemLogMessages/NotFoundError.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import { errorHandling } from "./errorHandling.js";

describe("errorHandling", () => {
    let mockFastify: any;
    let errorHandler: (error: Error, request: any, reply: any) => void;
    let mockReply: any;
    let mockRequest: any;

    beforeEach(() => {
        // Capture the error handler function
        mockFastify = {
            setErrorHandler: jest.fn((handler) => {
                errorHandler = handler as typeof errorHandler;
            }),
        };

        mockReply = {
            status: jest.fn().mockReturnThis(),
            send: jest.fn().mockReturnThis(),
        };

        mockRequest = {};

        // Mock SystemLogMessageService
        jest.spyOn(SystemLogMessageService, "getInstance").mockReturnValue({
            logFromError: jest.fn(),
            logFromUnknownError: jest.fn(),
        } as any);

        errorHandling(mockFastify);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("should register an error handler on fastify", () => {
        expect(mockFastify.setErrorHandler).toHaveBeenCalledTimes(1);
        expect(errorHandler).toBeDefined();
    });

    describe("ValidationError", () => {
        it("should respond with 400 and validation details", () => {
            const error = new ValidationError({
                path: ["name"],
                message: "Name is required",
                errorText: "This field is required",
                type: ValidationErrorType.required,
                value: "",
                schemaName: "UserSchema",
            });

            errorHandler(error, mockRequest, mockReply);

            expect(SystemLogMessageService.getInstance().logFromError).toHaveBeenCalledWith(error);
            expect(mockReply.status).toHaveBeenCalledWith(400);
            expect(mockReply.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    name: "ValidationError",
                    path: ["name"],
                    readableOnUi: true,
                    category: "validation",
                })
            );
        });
    });

    describe("PermissionError", () => {
        it("should respond with 403", () => {
            const error = new PermissionError({
                _hid: "Permission.1",
                type: "allow" as const,
                label: "Manage Users",
                schema: "Content__system__users",
                actions: ["create"],
            });

            errorHandler(error, mockRequest, mockReply);

            expect(SystemLogMessageService.getInstance().logFromError).toHaveBeenCalledWith(error);
            expect(mockReply.status).toHaveBeenCalledWith(403);
            expect(mockReply.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    readableOnUi: true,
                    category: "permission",
                })
            );
        });
    });

    describe("DataError", () => {
        it("should respond with 409", () => {
            const error = new DataError({ message: "Duplicate entry" });

            errorHandler(error, mockRequest, mockReply);

            expect(SystemLogMessageService.getInstance().logFromError).toHaveBeenCalledWith(error);
            expect(mockReply.status).toHaveBeenCalledWith(409);
            expect(mockReply.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: "Duplicate entry",
                    category: "data",
                })
            );
        });
    });

    describe("AdministrationError", () => {
        it("should respond with 500", () => {
            const error = new AdministrationError({ message: "Config failure" });

            errorHandler(error, mockRequest, mockReply);

            expect(SystemLogMessageService.getInstance().logFromError).toHaveBeenCalledWith(error);
            expect(mockReply.status).toHaveBeenCalledWith(500);
            expect(mockReply.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: "Config failure",
                    category: "administration",
                })
            );
        });
    });

    describe("NotFoundError", () => {
        it("should respond with 404 and NOT log it as an error", () => {
            const error = new NotFoundError({ message: "No content found" });

            errorHandler(error, mockRequest, mockReply);

            expect(SystemLogMessageService.getInstance().logFromError).not.toHaveBeenCalled();
            expect(SystemLogMessageService.getInstance().logFromUnknownError).not.toHaveBeenCalled();
            expect(mockReply.status).toHaveBeenCalledWith(404);
            expect(mockReply.send).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: "No content found",
                    category: "data",
                    variant: "warning",
                })
            );
        });
    });

    describe("Unknown errors", () => {
        it("should respond with 500 and generic message", () => {
            const error = new Error("Something unexpected");

            errorHandler(error, mockRequest, mockReply);

            expect(SystemLogMessageService.getInstance().logFromUnknownError).toHaveBeenCalledWith(error);
            expect(mockReply.status).toHaveBeenCalledWith(500);
            expect(mockReply.send).toHaveBeenCalledWith({
                message: "An internal server error occurred",
                readableOnUi: true,
                category: "administration",
                variant: "error",
            });
        });
    });
});
