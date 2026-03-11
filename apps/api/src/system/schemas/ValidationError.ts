import type { FieldPath } from "./ISchema.js";
import SystemLogMessageError from "../systemLogMessages/SystemLogMessageError.js";

export enum ValidationErrorType {
    required = "REQUIRED",
    general = "GENERAL",
}

type ErrorProps = {
    path: FieldPath,
    message: string,
    errorText?: string,
    type?: ValidationErrorType,
    value?: unknown,
    schemaName?: string,
    readableOnUi?: boolean,
};

export default class ValidationError extends SystemLogMessageError {

    private _path: FieldPath = [];
    private _type: ValidationErrorType;
    private _value: unknown;
    private _schemaName: string;
    private _errorText: string;

    constructor(error: ErrorProps) {
        super({
            message: error.message,
            category: "validation",
            readableOnUi: error.readableOnUi ?? true,
        });
        const {path, schemaName, type, value} = error;

        this._path = path;
        this._schemaName = schemaName;
        this._type = type ? type : ValidationErrorType.general;
        this._value = value ? value : undefined;
        this._errorText = error.errorText ? error.errorText : error.message;

        this._setMessage();
    }

    private _setMessage() {
        this.name = "ValidationError";
        this.message = `${this._errorText} for field [${this._path.join(".")}]`;
        this.message += this._schemaName ? ` in schema ${this._schemaName}` : "";
        this.message += this._value !== undefined ? " -- Wrong value: " + this._value.toString() : "";
    }

    get path () {
        return this._path;
    }

    get type () {
        return this._type;
    }

    get value() {
        return this._value;
    }

    get schemaName() {
        return this._schemaName;
    }

    get errorText() {
        return this._errorText;
    }

    set schemaName(schemaName: string) {
        this._schemaName = schemaName;
        this._setMessage();
    }

    set value(value: unknown) {
        this._value = value;
        this._setMessage();
    }
  }
