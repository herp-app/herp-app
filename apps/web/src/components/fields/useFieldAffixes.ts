import { hasExpressions } from "herp-expressions";
import { useMemo } from "react";
import useResolvedText from "../../app/dataContext/useResolvedText";

/**
 * @file useFieldAffixes gives the prefix and suffix of a field as text. Both are field options and
 * may hold context pills, e.g. `{{context(contentValues:/article/code)}}` shows the code of the
 * referenced article. Each one is resolved on its own by useResolvedText, so an `error:` pill in
 * one never empties the other. In a form `contentValues` is served from formValues, so the same
 * pill shows the record in a display and the live values in a form. Every input and display widget
 * that shows a prefix or suffix uses this hook.
 */

/** The part of a field this hook reads. */
interface IFieldWithAffixes {
    options?: { prefix?: unknown; suffix?: unknown };
}

export interface IFieldAffixes {
    /** The prefix as text, undefined when there is none or it resolved to nothing. */
    prefix?: string;
    /** The suffix as text, undefined when there is none or it resolved to nothing. */
    suffix?: string;
    /** True while a pill of an affix still waits for its value (see useResolvedText). A widget that
     *  writes the affix into a value (the machine name) waits for it. */
    loading: boolean;
}

/** The text of an option, when it is one. */
function optionText(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

/** True when the prefix or the suffix of `field` holds a context pill. A host that renders the
 *  field outside a record scope (a table row) gives it a scope of its own only then. */
export function hasPillAffix(field: IFieldWithAffixes | undefined | null): boolean {
    const prefix = optionText(field?.options?.prefix);
    const suffix = optionText(field?.options?.suffix);
    return (!!prefix && hasExpressions(prefix)) || (!!suffix && hasExpressions(suffix));
}

/** The prefix and suffix of `field` as text, with their context pills resolved. The result is
 *  stable while the texts stay the same. */
export default function useFieldAffixes(field: IFieldWithAffixes | undefined | null): IFieldAffixes {
    const prefix = useResolvedText(optionText(field?.options?.prefix));
    const suffix = useResolvedText(optionText(field?.options?.suffix));
    return useMemo(() => ({
        prefix: prefix.text,
        suffix: suffix.text,
        loading: prefix.loading || suffix.loading,
    }), [prefix, suffix]);
}
