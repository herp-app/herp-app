import type { FieldsetLabelVariant, FieldsetVariant } from 'herp-types';
import { SectionCard } from "herp-ui";
import T, { useT } from "../../translation/Translation";
import { useAtomValue } from "jotai";
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, useForwardToParent } from "../LayoutFormInfoContext";

/**
 * @file Fieldset presentation: `LayoutFieldset` (a code-placed fieldset with its own container scope)
 * and `LayoutFieldsetRaw`, the shared header + body of fieldsets and collapses, rendered as the
 * herp-ui SectionCard in the yml variants section, card and bordered — title with an optional icon,
 * the source/platform badge as the card's meta, an optional translated description under the
 * header, and the fold toggle (chevron, custom icons, or the title when the toggle is hidden).
 * `collapseDisabled` takes the toggle away for now and keeps the content mounted.
 */

type Props = {
    children: React.ReactNode;
    _hid: string;
    label: string;
    collapsed?: boolean;
};

export default function LayoutFieldset(props: Props) {

    const forwardToParent = useForwardToParent();

    return <FormLayoutFormInfoProvider onDispatch={forwardToParent}>
        <Fieldset {...props} />
    </FormLayoutFormInfoProvider>
}

function Fieldset(props: Props) {
    const {children, label, collapsed} = props;

    const meta = useAtomValue(layoutElementMetaAtom);

    return <LayoutFieldsetRaw
        _hid=""
        badge={meta.badge}
        collapsed={collapsed}
        label={label}
    >
        {children}
    </LayoutFieldsetRaw>
}

type FieldsetRawProps = {
    badge?: React.ReactNode;
    children: React.ReactNode;
    _hid: string;
    label: string;
    /** Icon (name) shown before the label. */
    icon?: string;
    /** Static text under the header; translated. */
    description?: string;
    /** Visual wrapper. Default "section". */
    variant?: FieldsetVariant;
    /** Kept so ymls stay valid; the herp-ui SectionCard gives every title the same style. */
    labelVariant?: FieldsetLabelVariant;
    /** Show an expand/collapse toggle. Default true. */
    collapsible?: boolean;
    /** Nothing to fold right now: no toggle, the content stays mounted. Unlike switching
     *  `collapsible`, this never mounts the content again. */
    collapseDisabled?: boolean;
    /** Initial open state when collapsible. Default true. */
    defaultOpen?: boolean;
    /** Custom toggle icon (name) for the expanded state. Replaces the chevron;
     *  when both are set, the icon is swapped by state instead of turned. */
    iconExpanded?: string;
    /** Custom toggle icon (name) for the collapsed state. */
    iconCollapsed?: string;
    /** Hide the toggle icon entirely. The header label stays clickable so the
     *  section can still be expanded/collapsed. Default false. */
    hideToggleIcon?: boolean;
    /** @deprecated legacy collapse-element prop — `defaultOpen = !collapsed`. */
    collapsed?: boolean;
    /** @deprecated legacy alias for `labelVariant`. */
    labelComponent?: FieldsetLabelVariant;
};

export function LayoutFieldsetRaw(props: FieldsetRawProps) {
    const t = useT();
    const { badge, children, label } = props;
    const collapsible = props.collapsible ?? true;
    // Legacy `collapsed` maps to the inverse initial-open state.
    const defaultOpen = props.defaultOpen ?? (props.collapsed !== undefined ? !props.collapsed : true);

    return <SectionCard
        title={<T>{label}</T>}
        icon={props.icon || undefined}
        meta={badge}
        description={props.description ? <T>{props.description}</T> : undefined}
        variant={props.variant ?? "section"}
        collapsible={collapsible}
        collapseDisabled={props.collapseDisabled}
        defaultOpen={defaultOpen}
        collapseLabel={t("Collapse")}
        expandLabel={t("Expand")}
        expandedIcon={props.iconExpanded || undefined}
        collapsedIcon={props.iconCollapsed || undefined}
        hideToggle={props.hideToggleIcon}
    >
        {children}
    </SectionCard>;
}
