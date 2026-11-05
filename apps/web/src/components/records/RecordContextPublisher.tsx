import type { ISchema, IValues } from "herp-types";
import { useEffect } from "react";
import { useDataContextClear, useDataContextSet } from "../../app/dataContext/DataContext";

/**
 * @file Publishes a record's id and values into its DataContext (`contentId`, `contentValues`),
 * so displays rendered outside a tab resolve record-scoped filters and timelines like the display
 * page does. Used by the record modal, the mobile display screen and the actions of a timeline
 * entry (they act on the entry's record, not the timeline's host).
 */

type Props = {
    hid: string;
    values: IValues;
    schema: ISchema;
};

/**
 * What the display page publishes for its record: the id under `contentId`, the values under
 * `contentValues`. Mount it inside the record's own `DataContextProvider` — view base filters such
 * as `{{context(contentId:/contentId)}}` and timelines resolve against it, so a display rendered
 * outside a tab (record modal, mobile display screen) behaves like the display page. Cleared on
 * unmount.
 */
export default function RecordContextPublisher({ hid, values, schema }: Props) {
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const [setContentValues] = useDataContextSet("contentValues");
    const clearContentId = useDataContextClear("contentId");
    const clearContentValues = useDataContextClear("contentValues");
    useEffect(() => {
        setContentId({ contentId: hid });
        setContentValues(values, schema);
        return () => {
            clearContentId();
            clearContentValues();
        };
    }, [hid, values, schema, setContentId, setContentValues, clearContentId, clearContentValues]);
    return null;
}
