import type { ReactElement, ReactNode } from 'react';
import SidebarRight from '../SidebarRight';
import type { PageHostTargets } from './PageAreaTargetContext';

/**
 * @file The right sidebar of a page host (form, display or dashboard section) that holds the
 * layout's `rail` page area: the same resizable `SidebarRight` a kanban view uses for its edit
 * form. It opens only while a rail page area shows something; its width is remembered per person,
 * one width for every page. Outside a tab panel the host has no rail target, so the page renders
 * without a sidebar and the rail page area inline.
 */

/** `SidebarRight` id of the page rail: the key its width is remembered under. */
export const PAGE_RAIL_SIDEBAR_ID = 'pageAreaRail';

export function PageHostRail({ host, children }: { host: PageHostTargets; children: ReactNode }): ReactElement {
    if (!host.rail) return <>{children}</>;
    return (
        <SidebarRight id={PAGE_RAIL_SIDEBAR_ID} open={host.railOpen} sidebar={host.rail}>
            {children}
        </SidebarRight>
    );
}

export default PageHostRail;
