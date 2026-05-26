import type { FieldPath } from "./ISchema.js";

export type PopulatePath = FieldPath;
export type PopulateLevel = number;

export interface  Populate {
    paths?: PopulatePath[];
    level?: PopulateLevel;
}

