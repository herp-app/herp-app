import { IValues } from "./general";

export interface ITranslationStrings {
    [keys: string]: string;
}

export interface ITranslation extends IValues {
    type: "translation" | "untranslated";
    language: string;
    strings: ITranslationStrings;
}
