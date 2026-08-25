import type { IList } from "herp-types";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** ISO 639-1 codes; labels come from the runtime's Intl data. */
const CODES = [
    "aa", "ab", "ae", "af", "ak", "am", "an", "ar", "as", "av", "ay", "az", "ba", "be", "bg", "bi",
    "bm", "bn", "bo", "br", "bs", "ca", "ce", "ch", "co", "cr", "cs", "cu", "cv", "cy", "da", "de",
    "dv", "dz", "ee", "el", "en", "eo", "es", "et", "eu", "fa", "ff", "fi", "fj", "fo", "fr", "fy",
    "ga", "gd", "gl", "gn", "gu", "gv", "ha", "he", "hi", "ho", "hr", "ht", "hu", "hy", "hz", "ia",
    "id", "ig", "ii", "ik", "io", "is", "it", "iu", "ja", "jv", "ka", "kg", "ki", "kj", "kk", "kl",
    "km", "kn", "ko", "kr", "ks", "ku", "kv", "kw", "ky", "la", "lb", "lg", "li", "ln", "lo", "lt",
    "lu", "lv", "mg", "mh", "mi", "mk", "ml", "mn", "mr", "ms", "mt", "my", "na", "nb", "nd", "ne",
    "ng", "nl", "nn", "no", "nr", "nv", "ny", "oc", "oj", "om", "or", "os", "pa", "pi", "pl", "ps",
    "pt", "qu", "rm", "rn", "ro", "ru", "rw", "sa", "sc", "sd", "se", "sg", "si", "sk", "sl", "sm",
    "sn", "so", "sq", "sr", "ss", "st", "su", "sv", "sw", "ta", "te", "tg", "th", "ti", "tk", "tl",
    "tn", "to", "tr", "ts", "tt", "tw", "ty", "ug", "uk", "ur", "uz", "ve", "vi", "vo", "wa", "wo",
    "xh", "yi", "yo", "za", "zh", "zu",
];

/** The language's own name for itself (de → "Deutsch") — what pickers show. */
function endonymOf(code: string): string | undefined {
    try {
        return new Intl.DisplayNames(code, { type: "language" }).of(code) ?? undefined;
    } catch {
        return undefined;
    }
}

export default function languages(): IList {
    const labels = new Intl.DisplayNames("en", { type: "language" });
    return {
        type: "list",
        bundle: BUNDLE,
        name: "languages",
        label: "Languages",
        items: CODES.map((code) => {
            const endonym = endonymOf(code);
            return { key: code, label: labels.of(code) ?? code, ...(endonym && endonym !== code ? { symbol: endonym } : {}) };
        }),
    };
}
