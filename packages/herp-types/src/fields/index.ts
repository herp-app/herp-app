import { IFieldBlock } from "./IFieldBlock.js";
import { IFieldBoolean } from "./IFieldBoolean.js";
import { IFieldDate } from "./IFieldDate.js";
import { IFieldDocument } from "./IFieldDocuments.js";
import { IFieldEnumeration } from "./IFieldEnumeration.js";
import { IFieldFilter } from "./IFieldFilter.js";
import { IFieldMultiple } from "./IFieldMultiple.js";
import { IFieldNumber } from "./IFieldNumber.js";
import { IFieldPassword } from "./IFieldPassword.js";
import { IFieldReference } from "./IFieldReference.js";
import { IFieldReferenceMultiple } from "./IFieldReferenceMultiple.js";
import { IFieldReferenceBackwards } from "./IFieldReferenceBackwards.js";
import { IFieldSerial } from "./IFieldSerial.js";
import { IFieldString } from "./IFieldString.js";
import { IFieldKeyValue } from "./IFieldKeyValue.js";

export type Fields = 
                                    IFieldBoolean
                                    | IFieldBlock
                                    | IFieldDate
                                    | IFieldDocument
                                    | IFieldEnumeration
                                    | IFieldMultiple
                                    | IFieldNumber
                                    | IFieldReference
                                    | IFieldReferenceMultiple
                                    | IFieldReferenceBackwards
                                    | IFieldSerial
                                    | IFieldPassword
                                    | IFieldFilter
                                    | IFieldString
                                    | IFieldKeyValue;