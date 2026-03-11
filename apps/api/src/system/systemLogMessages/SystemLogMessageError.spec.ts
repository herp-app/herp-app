import SystemLogMessageError from "./SystemLogMessageError.js";
import DataError from "./DataError.js";
import AdministrationError from "./AdministrationError.js";
import ValidationError from "../schemas/ValidationError.js";
import PermissionError from "../permissions/PermissionError.js";

describe("SystemLogMessageError", () => {

    it("should create an error with default values", () => {
        const error = new SystemLogMessageError({
            message: "Test error",
            category: "administration",
        });

        expect(error).toBeInstanceOf(Error);
        expect(error).toBeInstanceOf(SystemLogMessageError);
        expect(error.message).toBe("Test error");
        expect(error.category).toBe("administration");
        expect(error.variant).toBe("error");
        expect(error.readableOnUi).toBe(true);
        expect(error.details).toBeUndefined();
        expect(error.source).toBeUndefined();
        expect(error.timestamp).toBeInstanceOf(Date);
    });

    it("should create an error with custom values", () => {
        const error = new SystemLogMessageError({
            message: "Custom error",
            category: "data",
            variant: "warning",
            readableOnUi: false,
            details: "Some details",
            source: "test",
        });

        expect(error.message).toBe("Custom error");
        expect(error.category).toBe("data");
        expect(error.variant).toBe("warning");
        expect(error.readableOnUi).toBe(false);
        expect(error.details).toBe("Some details");
        expect(error.source).toBe("test");
    });

    it("should serialize to JSON", () => {
        const error = new SystemLogMessageError({
            message: "JSON test",
            category: "validation",
            variant: "info",
            readableOnUi: true,
            details: "detail info",
        });

        const json = error.toJSON();
        expect(json.name).toBe("SystemLogMessageError");
        expect(json.message).toBe("JSON test");
        expect(json.category).toBe("validation");
        expect(json.variant).toBe("info");
        expect(json.readableOnUi).toBe(true);
        expect(json.details).toBe("detail info");
        expect(json.timestamp).toBeDefined();
    });

    it("should have a stack trace", () => {
        const error = new SystemLogMessageError({
            message: "Stack test",
            category: "administration",
        });

        expect(error.stack).toBeDefined();
    });
});

describe("DataError", () => {

    it("should extend SystemLogMessageError with category 'data'", () => {
        const error = new DataError({ message: "Data not found" });

        expect(error).toBeInstanceOf(SystemLogMessageError);
        expect(error).toBeInstanceOf(DataError);
        expect(error.name).toBe("DataError");
        expect(error.category).toBe("data");
        expect(error.message).toBe("Data not found");
        expect(error.readableOnUi).toBe(true);
        expect(error.variant).toBe("error");
    });

    it("should allow custom variant and readableOnUi", () => {
        const error = new DataError({
            message: "Data warning",
            variant: "warning",
            readableOnUi: false,
        });

        expect(error.variant).toBe("warning");
        expect(error.readableOnUi).toBe(false);
    });
});

describe("AdministrationError", () => {

    it("should extend SystemLogMessageError with category 'administration'", () => {
        const error = new AdministrationError({ message: "Admin failure" });

        expect(error).toBeInstanceOf(SystemLogMessageError);
        expect(error).toBeInstanceOf(AdministrationError);
        expect(error.name).toBe("AdministrationError");
        expect(error.category).toBe("administration");
        expect(error.message).toBe("Admin failure");
    });
});

describe("ValidationError", () => {

    it("should extend SystemLogMessageError with category 'validation'", () => {
        const error = new ValidationError({
            path: ["field1"],
            message: "Field is required",
        });

        expect(error).toBeInstanceOf(SystemLogMessageError);
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.name).toBe("ValidationError");
        expect(error.category).toBe("validation");
        expect(error.readableOnUi).toBe(true);
        expect(error.path).toEqual(["field1"]);
    });

    it("should allow overriding readableOnUi", () => {
        const error = new ValidationError({
            path: ["field1"],
            message: "Internal validation",
            readableOnUi: false,
        });

        expect(error.readableOnUi).toBe(false);
    });
});

describe("PermissionError", () => {

    it("should extend SystemLogMessageError with category 'permission'", () => {
        const permission = {
            _hid: "Permission.1",
            type: "permission" as const,
            label: "Create Users",
            scope: "Content__system__users",
            actions: ["create"],
        };

        const error = new PermissionError(permission);

        expect(error).toBeInstanceOf(SystemLogMessageError);
        expect(error).toBeInstanceOf(PermissionError);
        expect(error.name).toBe("PermissionError");
        expect(error.category).toBe("permission");
        expect(error.readableOnUi).toBe(true);
        expect(error.message).toContain("Create Users");
        expect(error.permission).toEqual(permission);
    });
});
