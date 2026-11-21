import * as React from "react";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import { IconButton } from "../IconButton/IconButton";
import { Select } from "../Select/Select";
import { Tooltip } from "../Tooltip/Tooltip";
import styles from "./TablePagination.module.css";

/**
 * @file herp-ui TablePagination: the paging row below a table after MUI's (`count`, `page`,
 * `rowsPerPage`, `rowsPerPageOptions`, `onPageChange(event, page)`, `labelRowsPerPage`,
 * `labelDisplayedRows`, `getItemAriaLabel`, `showFirstButton`, `showLastButton`), right-aligned in
 * muted body text as on the designer's table board: "Rows per page" with a small Select, "1–25 of
 * 128", then the page buttons. `onRowsPerPageChange` gets the number (MUI: a change event). Texts
 * come in translated; the English defaults are only a fallback.
 */

export type TablePaginationButton = "first" | "previous" | "next" | "last";

export interface TablePaginationProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
    /** Number of rows in all pages. */
    count: number;
    /** The current page, starting at 0. */
    page: number;
    /** Rows on one page. */
    rowsPerPage: number;
    /** Choices of rows per page; the Select shows when there are two or more. Default 10, 25, 50, 100. */
    rowsPerPageOptions?: ReadonlyArray<number>;
    /** Called with the wanted page (starting at 0). */
    onPageChange: (event: React.MouseEvent<HTMLButtonElement>, page: number) => void;
    /** Called with the picked number of rows per page. */
    onRowsPerPageChange?: (rowsPerPage: number) => void;
    /** Text before the Select, already translated; default "Rows per page:". */
    labelRowsPerPage?: string;
    /** The range text, already translated; default "1–25 of 128". */
    labelDisplayedRows?: (info: { from: number; to: number; count: number; page: number }) => React.ReactNode;
    /** Accessible names of the page buttons, already translated; default "Go to first page" etc. */
    getItemAriaLabel?: (type: TablePaginationButton) => string;
    /** Shows the button to the first page. */
    showFirstButton?: boolean;
    /** Shows the button to the last page. */
    showLastButton?: boolean;
    /** Disables the page buttons and the Select (e.g. while loading). */
    disabled?: boolean;
    /** Class on the row (layout only). */
    className?: string;
}

const DEFAULT_ARIA: Record<TablePaginationButton, string> = {
    first: "Go to first page",
    previous: "Go to previous page",
    next: "Go to next page",
    last: "Go to last page",
};

const ICONS: Record<TablePaginationButton, string> = {
    first: "first_page",
    previous: "chevron_left",
    next: "chevron_right",
    last: "last_page",
};

export const TablePagination = React.forwardRef<HTMLDivElement, TablePaginationProps>(function TablePagination(props, ref) {
    const {
        count,
        page,
        rowsPerPage,
        rowsPerPageOptions = [10, 25, 50, 100],
        onPageChange,
        onRowsPerPageChange,
        labelRowsPerPage = "Rows per page:",
        labelDisplayedRows = ({ from, to, count: total }) => `${from}–${to} of ${total}`,
        getItemAriaLabel = (type) => DEFAULT_ARIA[type],
        showFirstButton = false,
        showLastButton = false,
        disabled = false,
        className,
        ...divProps
    } = props;

    const lastPage = Math.max(0, Math.ceil(count / rowsPerPage) - 1);
    const from = count === 0 ? 0 : page * rowsPerPage + 1;
    const to = Math.min(count, (page + 1) * rowsPerPage);
    const buttons: TablePaginationButton[] = [
        ...(showFirstButton ? ["first" as const] : []),
        "previous",
        "next",
        ...(showLastButton ? ["last" as const] : []),
    ];
    const target: Record<TablePaginationButton, number> = { first: 0, previous: page - 1, next: page + 1, last: lastPage };
    const blocked = (type: TablePaginationButton) => disabled || (type === "first" || type === "previous" ? page <= 0 : page >= lastPage);

    return (
        <div {...divProps} ref={ref} className={cx(styles.root, className)}>
            {rowsPerPageOptions.length > 1 && (
                <div className={styles.rowsPerPage}>
                    <span aria-hidden="true">{labelRowsPerPage}</span>
                    <Select
                        className={styles.select}
                        size="small"
                        label={labelRowsPerPage}
                        hideLabel
                        disabled={disabled}
                        value={String(rowsPerPage)}
                        options={rowsPerPageOptions.map((option) => ({ value: String(option), label: String(option) }))}
                        onValueChange={(value) => {
                            if (value !== null) {
                                onRowsPerPageChange?.(Number(value));
                            }
                        }}
                    />
                </div>
            )}
            <span className={styles.range} aria-live="polite">{labelDisplayedRows({ from, to, count, page })}</span>
            <div className={styles.buttons}>
                {buttons.map((type) => (
                    <Tooltip key={type} title={blocked(type) ? "" : getItemAriaLabel(type)}>
                        <IconButton
                            aria-label={getItemAriaLabel(type)}
                            disabled={blocked(type)}
                            onClick={(event) => onPageChange(event, target[type])}
                        >
                            <Icon name={ICONS[type]} size="md" />
                        </IconButton>
                    </Tooltip>
                ))}
            </div>
        </div>
    );
});

TablePagination.displayName = "TablePagination";
