import type { IBlockDocument } from "herp-blocks";

/**
 * @file The PDF target of the shared block model (herp-blocks): what only a
 * printed document knows — page format, margins, stationery, the running footer
 * and a free stylesheet. Blocks, bindings, slots and style tokens come from the
 * package and read the same in every target.
 *
 * `css` (with the blocks' `className`) is the explicitly HTML-only escape hatch —
 * a template that uses it is bound to the HTML renderer, and that is a fair
 * trade for full styling freedom.
 */

export interface IPageSetup {
    /** Page format: an ISO paper ("A4", "A6", "B5", also "A6 landscape"), "Letter", or an
     *  explicit "210mm 297mm". */
    size?: string;
    /** Margins in mm: [top, right, bottom, left]. */
    margin?: [number, number, number, number];
    /** Page-1 overrides — the address window and the letterhead's free zone
     *  usually push the first page's content further down. */
    firstPage?: { marginTop?: number };
    /**
     * Key of the stationery the document is printed on — looked up in the JOB'S
     * TENANT, so one template serves tenants whose paper differs. The ONE way to
     * a letterhead: what is printed under a page is the stationery's business
     * (uploaded or designed there), never a second set of assets here.
     */
    stationery?: string;
    /** Running footer on every page: one text, or parts placed left, center
     *  and right. `{{page}}` / `{{pages}}` are the renderer's counters, not
     *  data bindings; a newline starts a new footer line. */
    footer?: string | IFooterPart[];
}

export interface IFooterPart {
    text: string;
    align?: "left" | "center" | "right";
    /** pt */
    size?: number;
}

export interface IPdfTemplate extends IBlockDocument {
    page?: IPageSetup;
    /** HTML renderer only: free stylesheet of this template. */
    css?: string;
}
