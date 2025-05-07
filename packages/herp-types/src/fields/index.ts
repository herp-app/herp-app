import { IField } from "../IFields";
import { IFieldBlock } from "./IFieldBlock";
import { IFieldBoolean } from "./IFieldBoolean";
import { IFieldDate } from "./IFieldDate";
import { IFieldDocument } from "./IFieldDocuments";
import { IFieldEnumeration } from "./IFieldEnumeration";
import { IFieldFilter } from "./IFieldFilter";
import { IFieldKeyValue } from "./IFieldKeyValue";
import { IFieldMultiple } from "./IFieldMultiple";
import { IFieldNumber } from "./IFieldNumber";
import { IFieldPassword } from "./IFieldPassword";
import { IFieldReference } from "./IFieldReference";
import { IFieldReferenceBackwards } from "./IFieldReferenceBackwards";
import { IFieldSerial } from "./IFieldSerial";
import { IFieldString } from "./IFieldString";

export type Fields = 
                                    IFieldBoolean
                                    | IFieldBlock
                                    | IFieldDate
                                    | IFieldDocument
                                    | IFieldEnumeration
                                    | IFieldMultiple
                                    | IFieldNumber
                                    | IFieldReference
                                    | IFieldReferenceBackwards
                                    | IFieldSerial
                                    | IFieldPassword
                                    | IFieldFilter
                                    | IFieldKeyValue
                                    | IFieldString;