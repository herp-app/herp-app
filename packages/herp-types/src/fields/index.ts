import type { IFieldBlock } from "./IFieldBlock.js";
import type { IFieldBoolean } from "./IFieldBoolean.js";
import type { IFieldDate } from "./IFieldDate.js";
import type { IFieldDateRange } from "./IFieldDateRange.js";
import type { IFieldDocument } from "./IFieldDocuments.js";
import type { IFieldEnumeration } from "./IFieldEnumeration.js";
import type { IFieldFilter } from "./IFieldFilter.js";
import type { IFieldMultiple } from "./IFieldMultiple.js";
import type { IFieldNumber } from "./IFieldNumber.js";
import type { IFieldPassword } from "./IFieldPassword.js";
import type { IFieldSecret } from "./IFieldSecret.js";
import type { IFieldReference } from "./IFieldReference.js";
import type { IFieldReferenceMultiple } from "./IFieldReferenceMultiple.js";
import type { IFieldReferenceBackwards } from "./IFieldReferenceBackwards.js";
import type { IFieldSerial } from "./IFieldSerial.js";
import type { IFieldString } from "./IFieldString.js";
import type { IFieldKeyValue } from "./IFieldKeyValue.js";
import type { IFieldAsset } from "./IFieldAsset.js";
import type { IFieldDynamicDocumentSchema } from "./IFieldDynamicDocumentSchema.js";
import type { IFieldDynamicDocumentValues } from "./IFieldDynamicDocumentValues.js";
import type { IFieldVocabulary } from "./IFieldVocabulary.js";

/**
 * @file The union of the field definition types the web works with.
 */

export type Fields = 
                                    IFieldBoolean
                                    | IFieldBlock
                                    | IFieldDate
                                    | IFieldDateRange
                                    | IFieldDocument
                                    | IFieldEnumeration
                                    | IFieldMultiple
                                    | IFieldNumber
                                    | IFieldReference
                                    | IFieldReferenceMultiple
                                    | IFieldReferenceBackwards
                                    | IFieldSerial
                                    | IFieldPassword
                                    | IFieldSecret
                                    | IFieldFilter
                                    | IFieldString
                                    | IFieldKeyValue
                                    | IFieldAsset
                                    | IFieldDynamicDocumentSchema
                                    | IFieldDynamicDocumentValues
                                    | IFieldVocabulary;