import { PageHeader } from "herp-ui";
import React, { useEffect, useRef } from "react"
import MenuBreadcrumb from "../../components/menus/MenuBreadcrumb";
import { useSectionPortal } from "./SectionPortalContext";
import { useEmbeddedSection } from "./EmbeddedSection";
import styles from "./SectionHeader.module.css";

/**
 * @file Page header of a section on the herp-ui PageHeader: breadcrumb, an optional avatar left of
 * the title (also the `headerMedia` page-area target), title and subtitle with an optional meta line
 * under them (the `headerMeta` page-area target), and the actions on the right next to the panel's
 * portal space for section header actions. Embedded in another page it leaves the breadcrumb out and
 * uses the small header (heading style, `h2`). The frame (padding, page background, the line below)
 * is the app's.
 */

type Props = {
    title: string;
    subtitle?: string;
    actions?: React.ReactNode;
    /** Rendered after the actions' portal space, before `actions`. */
    actionsLeft?: React.ReactNode;
    /** Rendered left of the title block — an entity's face (e.g. an app icon). */
    avatar?: React.ReactNode;
    /** Rendered under the title and subtitle — e.g. a record's key chips. */
    meta?: React.ReactNode;
}

export default function SectionHeader (props: Props) {
    const { title, subtitle, actions, actionsLeft, avatar, meta } = props;
    const embedded = useEmbeddedSection();

    return <PageHeader
        className={styles.root}
        breadcrumb={embedded ? undefined : <MenuBreadcrumb />}
        media={avatar}
        title={title}
        titleComponent={embedded ? "h2" : "h1"}
        size={embedded ? "small" : "medium"}
        subtitle={subtitle}
        meta={meta}
        actions={<>
            {actionsLeft}
            <PortalSpace />
            {actions}
        </>}
    />;
}

function PortalSpace () {
    const contextPortal = useSectionPortal();
    const ref = useRef<HTMLDivElement>(null);

    // Use the panel-scoped portal container from context, falling back to the global one
    const elem = contextPortal ?? document.getElementById("section-header-actions");

    useEffect(() => {
        if (ref.current && elem) {
            ref.current.appendChild(elem);
        }

        return () => {
            if (elem && elem.parentNode) {
                // Move portal back to body only for the global fallback
                if (!contextPortal) {
                    document.body.appendChild(elem);
                }
            }
        }
    })

    return <div ref={ref}></div>;
}