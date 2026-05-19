import type { IField } from "./IFields.js";

export interface ISchema {
    [key: string]: IField;
}