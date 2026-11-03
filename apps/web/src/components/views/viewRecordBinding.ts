import type { ITabRecord } from "../../app/tabs/useTabRecord";
import React from "react";

/**
 * @file Where a view that opens records beside itself (list + detail) keeps the open record: the
 * tab entry of a view that is the tab's page (so the URL names it), else nothing — an embedded view
 * keeps it in its own state.
 */

/** The tab entry's record, for the view that is the tab's page — and for no other view below it. */
export interface IViewRecordBinding extends ITabRecord {
    viewHid: string;
}

export const ViewRecordBindingContext = React.createContext<IViewRecordBinding | undefined>(undefined);
