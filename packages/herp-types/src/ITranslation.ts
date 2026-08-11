import type { IValues } from "./general.js";

export interface ITranslationStrings {
    [keys: string]: string;
}

export interface ITranslation extends IValues {
    type: "translation" | "untranslated";
    language: string;
    /**
     * Owning bundle hid. Optional because system-level translation files sit outside any bundle;
     * a bundled translation needs it so bundle capture and the ensure writer can find it.
     */
    bundle?: string;
    strings: ITranslationStrings;
}
