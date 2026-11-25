import React, { createContext, useCallback, useContext } from 'react';
import { CircularProgress } from "herp-ui";
import Axios from 'axios';
import Config from '../../Config';
import { useAtomValue } from 'jotai';
import { translateText } from 'herp-expressions';
import { userAtom } from '../user/UserContext';
import placement from "../../ui/loadingIndicators/progressPlacement.module.css";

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

/** The current in-memory translation map. Used to feed `ctx.translations`
 *  to the herp-expressions resolver so data-input `translate` pills resolve
 *  against the loaded strings. */
export function getTranslations(): {[key: string]: string} {
    return translation;
}

/** Register a source string that has no translation yet: cache it (so it isn't
 *  reported twice) and POST it to the backend's untranslated store. Shared by
 *  the frontend `t()` and the herp-expressions resolver, so `translate` / `t`
 *  data-input pills feed the same `untranslated` collection as `t()`/`<T>`. */
export function reportMissingTranslationKey(key: string): void {
    if (!key || translation[key] !== undefined) return;
    translation[key] = key;
    Axios.post(Config.backend_uri + '/translations/' + selectedCountryCode, { stringId: key })
        .catch((e) => console.error("Could not report missing translation", e));
}

/**
 * A text that comes from data, in the user's language when it has a translation: the title of a
 * workflow task, the label of one of its buttons. A text without a translation stays as it is and
 * is NOT reported as untranslated, because such a text often names a record ("Order 2647004
 * arrived") and would fill the list of untranslated texts with one entry per record.
 */
export function translateKnown(text: string): string {
    const known = translation[text];
    return typeof known === "string" ? known : text;
}

function translateInternal(textId: string, replace?: {[key: string]: any}, sendRequests: boolean = true): string {
    // The templating logic ({{r}} replacements, {{t}} nesting, key lookup,
    // {{d}} conditionals/plurals, final substitution) lives in the shared
    // `translateText` (herp-expressions) so the data-input `translate` pill
    // resolves identically. The frontend-only concern — registering and
    // reporting missing keys — stays here via the `onMissingKey` callback.
    return translateText(textId, replace ?? {}, translation, (key) => {
        // Report (cache + backend) when enabled; otherwise just cache so the
        // key isn't requested again.
        if (sendRequests) reportMissingTranslationKey(key);
        else translation[key] = key;
    });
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
        return <CircularProgress size={60} className={placement.centered} />;
    }

    return props.children
}
