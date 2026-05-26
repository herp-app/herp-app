import type { FieldPath, IField, ISchema } from "herp-types";
import * as _ from "lodash";

const isField = (value: unknown): value is IField => {
    return typeof value === "object" && value !== null && "fieldType" in value;
};

const getFieldSettingsBySchemaPath = (schema: ISchema, schemaPath: FieldPath): IField | undefined => {
    const field = _.get(schema, schemaPath);
    return isField(field) ? field : undefined;
};

export {
    getFieldSettingsBySchemaPath,
};
