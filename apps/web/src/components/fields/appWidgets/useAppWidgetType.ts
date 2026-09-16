import type { IFieldWidgetTypeRecord } from "herp-types";
import useConfiguration from "../../../utils/useConfiguration";

/**
 * The widget type record behind a hid the static registries do not know — an app-provided type,
 * or a stale core hid. Cached like every configuration; a miss is not retried, the field falls
 * back to its default widget either way.
 */
export function useAppWidgetType(hid: string): { record: IFieldWidgetTypeRecord | undefined; loading: boolean } {
    const { data, isLoading, isError } = useConfiguration<IFieldWidgetTypeRecord | "">(`/fieldWidgets/types/${hid}`, { retry: false });
    const record = data && typeof data === "object" && data._hid ? data : undefined;
    return { record, loading: isLoading && !isError };
}
