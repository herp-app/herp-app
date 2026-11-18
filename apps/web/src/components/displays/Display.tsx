import type { FieldDesignMode, ISchema, IValues, LabelPlacement, LayoutField } from "herp-types";
import { useEffect, type ReactNode } from "react";
import { DisplayProvider } from "./DisplayContext"
import DisplayFieldsLayer from "./DisplayFieldsLayer"
import { DataContextProvider, useDataContextClear, useDataContextSet } from "../../app/dataContext/DataContext";
import { FieldPresentationBoundary } from "../fields/fieldPresentation";
import { READ_PRESENTATION_DATA } from "../../app/dataContext/presentationContext";

/**
 * @file `Display`: a display host. It renders a record through its Display configuration in a
 * data-context scope of its own (holding the record as `contentValues` while mounted, and
 * `presentation: read` from the first render on), and opens the presentation boundary of its fields
 * with the host defaults (field design, label placement). It may hide the record's empty fields
 * (`hideEmptyFields`).
 */

type Props = {
    schema: ISchema;
    layouts?: LayoutField;
    values?: IValues;
    /** Host default field design (the display's / view's `defaultFieldDesign`).
     *  Provided to every field through the presentation boundary; slots and
     *  placements override it. Unset: the enclosing field's framing, outside any
     *  field `DEFAULT_FIELD_DESIGN`. */
    defaultFieldDesign?: FieldDesignMode;
    /** Host default label placement (`defaultLabelPlacement`). Unset: no host
     *  proposal (the system default applies unless a slot or placement proposes). */
    defaultLabelPlacement?: LabelPlacement;
    /** Hide the record's empty fields (the display's `hideEmptyFields`; only the display page passes
     *  it). The viewer can show them again with the per-person show-empty switch. */
    hideEmptyFields?: boolean;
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
    const { schema, layouts, values, defaultFieldDesign, defaultLabelPlacement, hideEmptyFields, slotOverrides } = props;
    if (!values) return null;
    return (
        // `presentation: read` is the provider's initial data — seeded synchronously, so a layout
        // condition on `ctx_presentation` never sees an outer form's mode on the first render.
        <DataContextProvider contextName="display" initialData={READ_PRESENTATION_DATA}>
            <DisplayPublishContext schema={schema} values={values} />
            <DisplayProvider schema={schema} values={values} layouts={layouts}>
                <FieldPresentationBoundary fieldDesign={defaultFieldDesign} labelPlacement={defaultLabelPlacement}>
                    <DisplayFieldsLayer schema={schema} values={values} layouts={layouts} slotOverrides={slotOverrides} hideEmptyFields={hideEmptyFields} />
                </FieldPresentationBoundary>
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
