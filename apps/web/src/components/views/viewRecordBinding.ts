import type { ITabRecord } from "../../app/tabs/useTabRecord";
import React from "react";

/**
 * @file Where a view that opens records beside itself (list + detail) keeps the open record: the
 * tab entry of a view that is the tab's page (so the URL names it), else nothing — an embedded view
 * keeps it in its own state. It also tells a view whether it is the tab's page, so it can fill the
 * page's height. An embedded view has no height given.
 */

/** The tab entry's record, for the view that is the tab's page — and for no other view below it. */
export interface IViewRecordBinding extends ITabRecord {
    viewHid: string;
}

export const ViewRecordBindingContext = React.createContext<IViewRecordBinding | undefined>(undefined);

/** True for the view that is the page of its tab: it has the page's height to fill. An embedded
 *  view (in a dashboard or a display) has no height given and grows with its content. */
export function useIsTabPageView(viewHid: string): boolean {
    return React.useContext(ViewRecordBindingContext)?.viewHid === viewHid;
}
