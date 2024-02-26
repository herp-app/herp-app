import { FieldPath } from "./ISchema";

export type PopulatePath = FieldPath;
export type PopulateLevel = number;

export interface  Populate {
    paths?: PopulatePath[];
    level?: PopulateLevel;
}

