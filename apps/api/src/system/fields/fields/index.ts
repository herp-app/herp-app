import { IField } from '../Field';
import FieldBoolean, { IFieldBoolean } from './FieldBoolean';
import FieldDate, { IFieldDate } from './FieldDate';
import FieldEnumeration, { IFieldEnumeration } from './FieldEnumeration';
import FieldMultiple, { IFieldMultiple } from './FieldMultiple';
import FieldNumber, { IFieldNumber } from './FieldNumber';
import FieldPassword, { IFieldPassword } from './FieldPassword';
import FieldSchema, { IFieldSchema } from './FieldSchema';
import FieldSerial, { IFieldSerial } from './FieldSerial';
import FieldString, { IFieldString } from './FieldString';
import FieldDocument, { IFieldDocument } from './FieldDocument';
import FieldBlock, { IFieldBlock } from './FieldBlock';
import FieldHid, { IFieldHid } from './FieldHid';
import FieldReference, { IFieldReference } from './FieldReference';
import FieldReferenceMultiple, { IFieldReferenceMultiple } from './FieldReferenceMultiple';
import FieldKeyValue, { IFieldKeyValue } from './FieldKeyValue';
import FieldUnknown, { IFieldUnknown } from './FieldUnknown';
import FieldReferenceBackwards, { IFieldReferenceBackwards } from './FieldReferenceBackwards';
import FieldFilter, { IFieldFilter } from './FieldFilter';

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
    FieldSerial,
    FieldHid,
    FieldReference,
    FieldReferenceBackwards,
    FieldReferenceMultiple,
    FieldKeyValue,
    FieldUnknown,
    FieldFilter,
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
                                    | IFieldSerial 
                                    | IFieldReference 
                                    | IFieldReferenceBackwards
                                    | IFieldReferenceMultiple 
                                    | IFieldKeyValue
                                    | IFieldFilter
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
        default:
            throw new Error(`field with the fieldType ${fieldDefinition.fieldType} does not exist`);
    }
}
