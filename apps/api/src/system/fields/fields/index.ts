import type { IField } from '../Field.js';
import type { IFieldBoolean } from './FieldBoolean.js';
import type { IFieldDate } from './FieldDate.js';
import type { IFieldEnumeration } from './FieldEnumeration.js';
import type { IFieldMultiple } from './FieldMultiple.js';
import type { IFieldNumber } from './FieldNumber.js';
import type { IFieldPassword } from './FieldPassword.js';
import type { IFieldSecret } from './FieldSecret.js';
import type { IFieldSchema } from './FieldSchema.js';
import type { IFieldSerial } from './FieldSerial.js';
import type { IFieldString } from './FieldString.js';
import type { IFieldDocument } from './FieldDocument.js';
import type { IFieldBlock } from './FieldBlock.js';
import type { IFieldHid } from './FieldHid.js';
import type { IFieldReference } from './FieldReference.js';
import type { IFieldReferenceMultiple } from './FieldReferenceMultiple.js';
import type { IFieldKeyValue } from './FieldKeyValue.js';
import type { IFieldUnknown } from './FieldUnknown.js';
import type { IFieldReferenceBackwards } from './FieldReferenceBackwards.js';
import type { IFieldFilter } from './FieldFilter.js';
import type { IFieldAsset } from './FieldAsset.js';
import type { IFieldDynamicDocumentSchema } from './FieldDynamicDocumentSchema.js';
import type { IFieldDynamicDocumentValues } from './FieldDynamicDocumentValues.js';
import type { IFieldVocabulary } from './FieldVocabulary.js';
import type { IFieldMeasure } from './FieldMeasure.js';
import type { IFieldPercentage } from './FieldPercentage.js';
import type { IFieldDateOnly } from './FieldDateOnly.js';
import type { IFieldPhone } from './FieldPhone.js';
import type { IFieldDateRange } from './FieldDateRange.js';
import FieldBoolean from './FieldBoolean.js';
import FieldDate from './FieldDate.js';
import FieldEnumeration from './FieldEnumeration.js';
import FieldMultiple from './FieldMultiple.js';
import FieldNumber from './FieldNumber.js';
import FieldPassword from './FieldPassword.js';
import FieldSecret from './FieldSecret.js';
import FieldSchema from './FieldSchema.js';
import FieldSerial from './FieldSerial.js';
import FieldString from './FieldString.js';
import FieldDocument from './FieldDocument.js';
import FieldBlock from './FieldBlock.js';
import FieldHid from './FieldHid.js';
import FieldReference from './FieldReference.js';
import FieldReferenceMultiple from './FieldReferenceMultiple.js';
import FieldKeyValue from './FieldKeyValue.js';
import FieldUnknown from './FieldUnknown.js';
import FieldReferenceBackwards from './FieldReferenceBackwards.js';
import FieldFilter from './FieldFilter.js';
import FieldAsset from './FieldAsset.js';
import FieldDynamicDocumentSchema from './FieldDynamicDocumentSchema.js';
import FieldDynamicDocumentValues from './FieldDynamicDocumentValues.js';
import FieldVocabulary from './FieldVocabulary.js';
import FieldMeasure from './FieldMeasure.js';
import FieldPercentage from './FieldPercentage.js';
import FieldDateOnly from './FieldDateOnly.js';
import FieldPhone from './FieldPhone.js';
import FieldDateRange from './FieldDateRange.js';

/**
 * @file The registry of the field types: the list of field classes and the factory that builds a
 * field instance from its definition.
 */

export default [
    FieldBoolean,
    FieldString,
    FieldDocument,
    FieldMultiple,
    FieldSchema,
    FieldDate,
    FieldNumber,
    FieldBlock,
    FieldEnumeration,
    FieldPassword,
    FieldSecret,
    FieldSerial,
    FieldHid,
    FieldReference,
    FieldReferenceBackwards,
    FieldReferenceMultiple,
    FieldKeyValue,
    FieldUnknown,
    FieldFilter,
    FieldAsset,
    FieldDynamicDocumentSchema,
    FieldDynamicDocumentValues,
    FieldVocabulary,
    FieldMeasure,
    FieldPercentage,
    FieldDateOnly,
    FieldPhone,
    FieldDateRange,
];

export type IFields = IFieldDate
                                    | IFieldNumber
                                    | IFieldBlock
                                    | IFieldBoolean 
                                    | IFieldString 
                                    | IFieldDocument 
                                    | IFieldMultiple 
                                    | IFieldSchema 
                                    | IFieldHid 
                                    | IFieldEnumeration
                                    | IFieldPassword 
                                    | IFieldSecret
                                    | IFieldSerial 
                                    | IFieldReference 
                                    | IFieldReferenceBackwards
                                    | IFieldReferenceMultiple 
                                    | IFieldKeyValue
                                    | IFieldFilter
                                    | IFieldAsset
                                    | IFieldDynamicDocumentSchema
                                    | IFieldDynamicDocumentValues
                                    | IFieldVocabulary
                                    | IFieldMeasure
                                    | IFieldPercentage
                                    | IFieldDateOnly
                                    | IFieldPhone
                                    | IFieldDateRange
                                    | IField;

/**
 * Generates a field instance depending on the given definition
 *
 * @export
 * @param {IFields} fieldDefinition
 * @return {*}
 */
export function getFieldInstance(fieldDefinition: IFields) {
    if (!fieldDefinition.fieldType) {
        throw new Error(`field needs a fieldType property. Field: ${fieldDefinition.name}`);
    }

    switch (fieldDefinition.fieldType) {
        case 'hid':
            return new FieldHid(fieldDefinition as IFieldHid);
        case 'string':
            return new FieldString(fieldDefinition as IFieldString);
        case 'number':
            return new FieldNumber(fieldDefinition as IFieldNumber);
        case 'date':
            return new FieldDate(fieldDefinition as IFieldDate);
        case 'boolean':
            return new FieldBoolean(fieldDefinition as IFieldBoolean);
        case 'document':
            return new FieldDocument(fieldDefinition as IFieldDocument);
        case 'multiple':
            return new FieldMultiple(fieldDefinition as IFieldMultiple);
        case 'schema':
            return new FieldSchema(fieldDefinition as IFieldSchema);
        case 'block':
            return new FieldBlock(fieldDefinition as IFieldBlock);
        case 'enumeration':
            return new FieldEnumeration(fieldDefinition as IFieldEnumeration);
        case 'password':
            return new FieldPassword(fieldDefinition as IFieldPassword);
        case 'secret':
            return new FieldSecret(fieldDefinition as IFieldSecret);
        case 'serial':
            return new FieldSerial(fieldDefinition as IFieldSerial);
        case 'reference':
            return new FieldReference(fieldDefinition as IFieldReference);
        case 'referenceBackwards':
            return new FieldReferenceBackwards(fieldDefinition as IFieldReferenceBackwards);
        case 'referenceMultiple':
            return new FieldReferenceMultiple(fieldDefinition as IFieldReferenceMultiple);
        case 'keyValue':
            return new FieldKeyValue(fieldDefinition as IFieldKeyValue);
        case 'unknown':
            return new FieldUnknown(fieldDefinition as IFieldUnknown);
        case 'filter':
            return new FieldFilter(fieldDefinition as IFieldFilter);
        case 'asset':
            return new FieldAsset(fieldDefinition as IFieldAsset);
        case 'dynamicDocumentSchema':
            return new FieldDynamicDocumentSchema(fieldDefinition as IFieldDynamicDocumentSchema);
        case 'dynamicDocumentValues':
            return new FieldDynamicDocumentValues(fieldDefinition as IFieldDynamicDocumentValues);
        case 'vocabulary':
            return new FieldVocabulary(fieldDefinition as IFieldVocabulary);
        case 'measure':
            return new FieldMeasure(fieldDefinition as IFieldMeasure);
        case 'percentage':
            return new FieldPercentage(fieldDefinition as IFieldPercentage);
        case 'dateOnly':
            return new FieldDateOnly(fieldDefinition as IFieldDateOnly);
        case 'phone':
            return new FieldPhone(fieldDefinition as IFieldPhone);
        case 'dateRange':
            return new FieldDateRange(fieldDefinition as IFieldDateRange);
        default:
            throw new Error(`field with the fieldType ${fieldDefinition.fieldType} does not exist`);
    }
}
