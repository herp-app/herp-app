import React, { createContext, useCallback, useContext } from 'react';
import Axios from 'axios';
import Config from '../../Config';
import { CircularProgress } from '@mui/material';
import { useAtomValue } from 'jotai';
import { userAtom } from '../user/UserContext';

let translation: {[key: string]: string} = {};
let selectedCountryCode = "en";

const TranslationContext = createContext<{ enabled: boolean }>({ enabled: true });

export function TranslationProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
    const value = React.useMemo(() => ({ enabled }), [enabled]);
    return <TranslationContext.Provider value={value}>{children}</TranslationContext.Provider>;
}

async function loadTranslation(countryCode: string) {
    try {
        const response: any = await Axios.get(Config.backend_uri +'/translations/' + countryCode);
        translation = response.data.strings;
    } catch (e) {
        console.error("Could not load the translations", e);
    }
}

export type TranslationLoaderFn = (countryCode: string) => Promise<{[key: string]: string}>;

/** Replace the in-memory translation map with a custom-loaded set.
 *  Used by callers (e.g. install flow) that fetch from a different endpoint. */
export function setTranslationStrings(strings: {[key: string]: string}) {
    translation = strings;
}

function translateInternal(textId: string, replace?: {[key: string]: any}, sendRequests: boolean = true): string {
    if (textId === undefined || textId === null) {
        return "";
    }
    // Defensive: callers occasionally pass non-string values (e.g. a half-
    // filled enumeration entry where the label is null/number/object). The
    // string-only `match`/`replace` chain below would crash; coerce to string.
    if (typeof textId !== "string") {
        textId = String(textId);
    }

    let textToTranslate = textId;

    let replacements: {[key: string]: any} = replace ? replace : {};
    // extract {{r()}} with given replacements
    // r stands for replacement
    textId.match(/(\{\{r\()(.*?)(\)\}\})/g)?.forEach((replace, key) => {
        const subText = replace.replace("{{r(", "").replace(")}}", "");
        const [replaceKey, replaceValue] = subText.split(",");
        if (replaceKey && replaceValue) {
            replacements[replaceKey.trim()] = replaceValue.trim();
        }
        textToTranslate = textToTranslate.replace("{{r(" + subText + ")}}", "");
    });

    // look if a {{t()}} is in the string
    // t stands for translation
    textId.match(/(\{\{t\()(.*?)(\)\}\})/g)?.forEach((replace, key) => {
        const subText = replace.replace("{{t(", "").replace(")}}", "");
        replacements["$t" + key + "$"] = translateInternal(subText, undefined, sendRequests);
        textToTranslate = textToTranslate.replace("{{t(" + subText + ")}}", "$t" + key + "$");
    });


    let output: string = textToTranslate.trim();

    if (translation && translation.hasOwnProperty(output)) {
        output = translation[output];
    } else {
        if (textToTranslate) {
            // add textid to translations to prevent further requesting of the untranslated textId
            translation[textToTranslate] = textToTranslate;
            // only send request to log missing translation when requests are enabled
            if (sendRequests) {
                Axios.post(Config.backend_uri +'/translations/' + selectedCountryCode, { stringId: textToTranslate }).catch((e) => console.error("Could not load the translations", e));
            }
        }
    }

    // look if a {{d()}} is in the string
    // d stands for depending
    output.match(/(\{\{d\()(.*?)(\)\}\})/g)?.forEach((replace, key) => {
        const subText = replace.replace("{{d(", "").replace(")}}", "");
        const cleanText = subText.replace(/\s{2,}/g, ' '); // remove doubled whitespaces

        let dependentString = "";

        // split clean text in conditions
        const conditions = cleanText.split(";");

        if (!conditions) {
            return;
        }

        // check if last condition is default
        const lastCondition = conditions[conditions.length - 1].trim().split(">>");
        if (lastCondition.length === 2) {
            dependentString = lastCondition[1].trim();
        }

        // check if a condition matches
        for (const condition of conditions) {
            const logicalParts = condition.split(">>");

            if (logicalParts.length !== 2) {
                continue;
            }

            const fragments = logicalParts[0].trim().split(" ");
            if (fragments.length === 3) {
                const [replaceMatcher, condition, value] = fragments;
                const translation = logicalParts[1].trim();
                const valueToReplace = replacements[replaceMatcher];
                if (valueToReplace) {
                    const conditionValue = typeof valueToReplace === "number" ? Number(value) : String(value);

                    if (condition === "=" && valueToReplace === conditionValue) dependentString = translation;
                    if (condition === "!=" && valueToReplace !== conditionValue) dependentString = translation;
                    if (condition === ">" && valueToReplace > conditionValue) dependentString = translation;
                    if (condition === "<" && valueToReplace < conditionValue) dependentString = translation;
                    if (condition === ">=" && valueToReplace >= conditionValue) dependentString = translation;
                    if (condition === "<=" && valueToReplace <= conditionValue) dependentString = translation;
                }
            }
        }

        output = output.replace("{{d(" + subText + ")}}", dependentString);
    });

    for (const matcher in replacements) {
        output = output.replace(matcher, replacements[matcher]);
    }
    return output;
}

export function t(textId: string, replace?: {[key: string]: any}): string {
    return translateInternal(textId, replace, true);
}

export function useT(): (textId: string, replace?: {[key: string]: any}) => string {
    const { enabled } = useContext(TranslationContext);
    return useCallback((textId: string, replace?: {[key: string]: any}) => {
        return translateInternal(textId, replace, enabled);
    }, [enabled]);
}


export default function T (props: {children: string, replace?: {[key: string]: any}}) {
    const { enabled } = useContext(TranslationContext);
    return <>{translateInternal(props.children, props.replace, enabled)}</>
}


export function TranslationLoader(props: {
    children: any;
    /** Override the country code (otherwise read from userAtom.language). */
    countryCode?: string;
    /** Custom loader, e.g. for the install flow that uses a public endpoint.
     *  When provided, the returned strings replace the translation map. */
    customLoader?: TranslationLoaderFn;
}) {
    const [loaded, setLoaded]: [boolean, Function] = React.useState(false);
    const user = useAtomValue(userAtom);

    const effectiveCountryCode = props.countryCode ?? (user.language ? user.language : "en");
    selectedCountryCode = effectiveCountryCode;

    const load = async () => {
        if (props.customLoader) {
            try {
                const strings = await props.customLoader(effectiveCountryCode);
                setTranslationStrings(strings);
            } catch (e) {
                console.error("Could not load the translations via customLoader", e);
            }
        } else {
            await loadTranslation(effectiveCountryCode);
        }
        setLoaded(true);
    }

    React.useEffect(() => {
            setLoaded(false);
            load();
    }, [effectiveCountryCode, props.customLoader]);

    if (!loaded) {
        return <CircularProgress size={60} sx={{ml: "auto", mr: "auto"}} />;
    }

    return props.children
}
