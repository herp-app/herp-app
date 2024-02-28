import React from 'react';
import Axios from 'axios';
import Config from '../../Config';
import { CircularProgress } from '@mui/material';
import { UsersContext } from '../user/UserContext';

let translation: {[key: string]: string} = {};
let selectedCountryCode = "en";

async function loadTranslation(countryCode: string) {
    try {
        const response: any = await Axios.get(Config.backend_uri +'/translations/' + countryCode);
        translation = response.data.strings;
    } catch (e) {
        console.error("Could not load the translations", e); 
    }
}

export function t (textId: string, replace?: {[key: string]: any}): string {
    if (textId === undefined) {
        return "";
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
        replacements["$t" + key + "$"] = t(subText);
        textToTranslate = textToTranslate.replace("{{t(" + subText + ")}}", "$t" + key + "$");
    });
    

    let output: string = textToTranslate.trim();

    if (translation && translation.hasOwnProperty(output)) {
        output = translation[output];
    } else {
        // if not exists send to server to log missing translation
        if (textToTranslate) {
            // add textid to translations to prevent further requesting of the untranslated textId
            translation[textToTranslate] = textToTranslate; 
            Axios.post(Config.backend_uri +'/translations/' + selectedCountryCode, { stringId: textToTranslate }).catch((e) => console.error("Could not load the translations", e));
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


export default function T (props: {children: string, replace?: {[key: string]: any}}) {
    return <>{t(props.children, props.replace)}</>
}


export function TranslationLoader(props: {children: any}) {
    const [loaded, setLoaded]: [boolean, Function] = React.useState(false);
    const { user }= React.useContext(UsersContext);

    selectedCountryCode = (user.language) ? user.language : "en";

    const load = async () => {
        await loadTranslation(selectedCountryCode);

        setLoaded(true); 
    }

    React.useEffect(() => {
            load();
    }, [user.language]);
    
    if (!loaded) {
        return <CircularProgress size={60} sx={{ml: "auto", mr: "auto"}} />;
    }

    return props.children
}