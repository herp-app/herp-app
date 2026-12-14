import type { IForm } from "herp-types";
import useConfiguration from "../../../../../utils/useConfiguration";
import { isCompactForm } from "./recordFormSize";

/**
 * @file Where a reference's create or edit form opens: a small form (`isCompactForm`) right below the
 * field or list, a bigger one in the record window. While the form loads it opens nowhere; a form
 * that cannot be loaded goes to the window, which says so.
 */

export interface RecordFormPlacement {
    /** Open the form below the field or list. */
    inline: boolean;
    /** Open the record window on the form. */
    window: boolean;
}

/** Where the form `formId` opens; no form: nowhere. `editing`: on an existing record. */
export function useRecordFormPlacement(formId: string | undefined, editing: boolean): RecordFormPlacement {
    const { data: form, error } = useConfiguration<IForm>(formId ? `/forms/${formId}` : undefined);
    if (!formId) return { inline: false, window: false };
    const inline = !!form && isCompactForm(form, editing);
    return { inline, window: (!!form && !inline) || !!error };
}
