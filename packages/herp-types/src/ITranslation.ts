import type { IValues } from "./general.js";

export interface ITranslationStrings {
    [keys: string]: string;
}

export interface ITranslation extends IValues {
    type: "translation" | "untranslated";
    language: string;
    strings: ITranslationStrings;
}
