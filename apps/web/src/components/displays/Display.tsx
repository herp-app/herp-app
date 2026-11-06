import type { IFieldsDisplayDefaultConfiguration, ISchema, IValues, LayoutField } from "herp-types";
import { useEffect, type ReactNode } from "react";
import { DisplayProvider } from "./DisplayContext"
import DisplayFieldsLayer from "./DisplayFieldsLayer"
import { DataContextProvider, useDataContextClear, useDataContextSet } from "../../app/dataContext/DataContext";

/**
 * @file `Display`: renders a record through its Display configuration, in a data-context scope of
 * its own that holds the record as `contentValues` while the display is mounted.
 */

type Props = {
    schema: ISchema;
    layouts?: LayoutField;
    values?: IValues;
    /** Display-level cascade defaults (e.g. `fieldDesign`) forwarded to every
     *  field via DisplayFieldsLayer → FieldDisplay. */
    display?: IFieldsDisplayDefaultConfiguration;
    /** Code-only slot overrides (already resolved to nodes for this record) —
     *  render a host component into a named layout slot. */
    slotOverrides?: Record<string, ReactNode>;
}

/**
 * Renders a content record through its Display configuration.
 *
 * Wraps its render in a private `DataContextProvider` so the `contentValues`
 * key it publishes lives in its OWN data-context instance — not in the
 * surrounding page-level instance shared with sidebars, pill pickers, and
 * sibling Designer publishers. Two reasons:
 *
 *   1. **No clobber on unmount.** Display's `setContext` / cleanup write to
 *      its inner instance. When Display unmounts (e.g. the user clears a
 *      `contentId` upstream), only that inner instance disappears — the
 *      outer instance's `contentValues` (set by `DisplayDesignerInner` for
 *      the design-time schema) survives.
 *   2. **Correct scoping.** A `{{context(contentValues:./X)}}` template
 *      inside this Display's render walks the chain and finds the INNER
 *      `contentValues` (this Display's record). A template OUTSIDE Display
 *      (e.g. in a Designer sidebar or a sibling LayoutText) finds the
 *      OUTER `contentValues` (the surrounding form/designer scope), which
 *      is the intuitive resolution.
 */
export default function Display(props: Props) {
    const { schema, layouts, values, display, slotOverrides } = props;
    if (!values) return null;
    return (
        <DataContextProvider contextName="display">
            <DisplayPublishContext schema={schema} values={values} />
            <DisplayProvider schema={schema} values={values} layouts={layouts}>
                <DisplayFieldsLayer schema={schema} values={values} layouts={layouts} display={display} slotOverrides={slotOverrides} />
            </DisplayProvider>
        </DataContextProvider>
    );
}

/** Side-effect-only sub-component: publishes `contentValues` to the inner
 *  `DataContextProvider` instance. Lives as a child so the `useDataContextSet`
 *  hook resolves the active instance against the inner provider. */
function DisplayPublishContext({ schema, values }: { schema: ISchema; values: IValues }) {
    const [setContext] = useDataContextSet("contentValues");
    const clearContext = useDataContextClear("contentValues");
    // Set again whenever the record changes (a live update of a timeline entry, a refetch).
    useEffect(() => {
        setContext(values, schema);
    }, [values, schema, setContext]);
    // Cleared on unmount only. The clear is deferred to a microtask: synchronous atom writes
    // during the unmount commit raced with MUI portal cleanup in surrounding subtrees. In the
    // same effect as the set, that deferred clear ran after the next set and left the display
    // without its record after every change of its values.
    useEffect(() => () => { queueMicrotask(clearContext); }, [clearContext]);
    return null;
}
