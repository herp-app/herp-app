import { useState } from 'react';
import { SectionPortalProvider } from './SectionPortalContext';
import styles from './ScopedSectionActions.module.css';

/**
 * @file Local portal target for section header actions, so an embedded view
 * shows its action buttons above itself and not in the host's header. The anchor row is a CSS
 * module class; `anchorClassName` adds the caller's layout (herp-ui, handover 10.10).
 */

/**
 * Local anchor for `SectionHeaderActions` portals.
 *
 * Components that render a runtime `<View>` (`LayoutView` inside
 * Dashboards / Displays, `ViewPreview` inside the View Designer) sit
 * underneath a host `SectionHeader`. The view shell publishes its
 * action buttons via `SectionHeaderActions`, which walks the nearest
 * `SectionPortalContext` and would otherwise land in the host's own
 * action slot (mixing several views' actions together, or pushing them
 * next to the designer's Save button).
 *
 * This wrapper provides a *local* portal target: it overrides
 * `SectionPortalContext` so child views portal into the element it
 * renders above them. Outside that wrapper nothing changes — top-level
 * `ViewSection` keeps using the host `SectionHeader`'s slot.
 */
export function ScopedSectionActions({
    children, anchorClassName,
}: {
    children: React.ReactNode;
    /** Optional class for the anchor row (padding, alignment, …). */
    anchorClassName?: string;
}) {
    const [host, setHost] = useState<HTMLDivElement | null>(null);
    return (
        <>
            <div
                ref={setHost}
                className={anchorClassName ? `${styles.anchor} ${anchorClassName}` : styles.anchor}
            />
            <SectionPortalProvider container={host}>
                {children}
            </SectionPortalProvider>
        </>
    );
}
