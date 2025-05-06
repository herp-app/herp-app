import { IField } from "./IFields";

export interface ISchema {
    [key: string]: IField;
}