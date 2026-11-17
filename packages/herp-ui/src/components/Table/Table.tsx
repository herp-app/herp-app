import * as React from "react";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import styles from "./Table.module.css";

/**
 * @file herp-ui Table: the parts of a data table after MUI's (`TableContainer`, `Table`, `TableHead`,
 * `TableBody`, `TableRow`, `TableCell`, `TableSortLabel`) on native table elements, in the look of
 * the designer's table board: the container a scroll box (`outlined`: 1px divider, 4px corners), the
 * head on the paper ground with a stronger rule below and its text in bodyStrong, cells with 12px
 * padding (`small`: 4px above and below) and a divider below, numbers right-aligned in tabular
 * figures, rows tinted on hover (`hover`) and when `selected`. `stickyHeader` keeps the head in view
 * while the container scrolls. A cell in TableHead is a `th` with `scope="col"`; `sortDirection`
 * sets its `aria-sort`. TableSortLabel is the head's sort button with its arrow.
 */

type TableSection = "head" | "body";

const SectionContext = React.createContext<TableSection>("body");
const SizeContext = React.createContext<"medium" | "small">("medium");

export interface TableContainerProps extends React.HTMLAttributes<HTMLDivElement> {
    /** `plain` (default, as MUI) or `outlined`: a 1px divider frame with 4px corners. */
    variant?: "plain" | "outlined";
    /** The Table. */
    children?: React.ReactNode;
    /** Class on the container (layout only, e.g. its height). */
    className?: string;
}

/** The scroll box around a Table: it scrolls sideways (and down, given a height). */
export const TableContainer = React.forwardRef<HTMLDivElement, TableContainerProps>(function TableContainer(props, ref) {
    const { variant = "plain", className, ...divProps } = props;
    return <div {...divProps} ref={ref} className={cx(styles.container, className)} data-variant={variant} />;
});

TableContainer.displayName = "TableContainer";

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
    /** `medium` (default, 12px cell padding) or `small` (4px above and below). */
    size?: "medium" | "small";
    /** Keeps the head in view while the container scrolls. */
    stickyHeader?: boolean;
    /** TableHead and TableBody. */
    children?: React.ReactNode;
    /** Class on the table (layout only, e.g. a minimum width). */
    className?: string;
}

export const Table = React.forwardRef<HTMLTableElement, TableProps>(function Table(props, ref) {
    const { size = "medium", stickyHeader = false, className, children, ...tableProps } = props;
    return (
        <SizeContext.Provider value={size}>
            <table {...tableProps} ref={ref} className={cx(styles.table, className)} data-sticky-header={stickyHeader ? "" : undefined}>
                {children}
            </table>
        </SizeContext.Provider>
    );
});

Table.displayName = "Table";

export interface TableSectionProps extends React.HTMLAttributes<HTMLTableSectionElement> {
    /** The rows. */
    children?: React.ReactNode;
    /** Class on the section (layout only). */
    className?: string;
}

/** The head of a Table: its cells are column headers. */
export const TableHead = React.forwardRef<HTMLTableSectionElement, TableSectionProps>(function TableHead(props, ref) {
    const { className, ...sectionProps } = props;
    return (
        <SectionContext.Provider value="head">
            <thead {...sectionProps} ref={ref} className={cx(styles.head, className)} />
        </SectionContext.Provider>
    );
});

TableHead.displayName = "TableHead";

/** The body of a Table: the data rows. */
export const TableBody = React.forwardRef<HTMLTableSectionElement, TableSectionProps>(function TableBody(props, ref) {
    const { className, ...sectionProps } = props;
    return (
        <SectionContext.Provider value="body">
            <tbody {...sectionProps} ref={ref} className={cx(styles.body, className)} />
        </SectionContext.Provider>
    );
});

TableBody.displayName = "TableBody";

export interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
    /** Tints the row under the pointer (rows that open or select something). */
    hover?: boolean;
    /** Tints the row as selected. */
    selected?: boolean;
    /** The cells. */
    children?: React.ReactNode;
    /** Class on the row (layout only). */
    className?: string;
}

export const TableRow = React.forwardRef<HTMLTableRowElement, TableRowProps>(function TableRow(props, ref) {
    const { hover = false, selected = false, className, ...rowProps } = props;
    return (
        <tr
            {...rowProps}
            ref={ref}
            className={cx(styles.row, className)}
            data-hover={hover ? "" : undefined}
            data-selected={selected ? "" : undefined}
            aria-selected={selected ? true : rowProps["aria-selected"]}
        />
    );
});

TableRow.displayName = "TableRow";

export interface TableCellProps extends Omit<React.TdHTMLAttributes<HTMLTableCellElement>, "align"> {
    /** Text alignment; `right` for numbers (then in tabular figures). Default left. */
    align?: "left" | "center" | "right" | "inherit";
    /** `normal` (default), `checkbox` (a narrow cell for a selection control) or `none`. */
    padding?: "normal" | "checkbox" | "none";
    /** Overrides the size of the Table for this cell. */
    size?: "medium" | "small";
    /** In a head cell: the column's current sort, announced as `aria-sort`. */
    sortDirection?: "asc" | "desc" | false;
    /** Forces a header cell (`th`) or a data cell (`td`); by default the TableHead decides. */
    variant?: "head" | "body";
    /** The content. */
    children?: React.ReactNode;
    /** Class on the cell (layout only). */
    className?: string;
}

export const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(function TableCell(props, ref) {
    const { align, padding = "normal", size, sortDirection, variant, className, scope, ...cellProps } = props;
    const section = React.useContext(SectionContext);
    const tableSize = React.useContext(SizeContext);
    const isHead = (variant ?? section) === "head";
    const Element = isHead ? "th" : "td";
    const ariaSort = sortDirection === "asc" ? "ascending" : sortDirection === "desc" ? "descending" : undefined;
    return (
        <Element
            {...cellProps}
            ref={ref}
            scope={isHead ? scope ?? "col" : scope}
            aria-sort={isHead ? ariaSort : undefined}
            className={cx(styles.cell, className)}
            data-head={isHead ? "" : undefined}
            data-align={align}
            data-padding={padding}
            data-size={size ?? tableSize}
        />
    );
});

TableCell.displayName = "TableCell";

export interface TableSortLabelProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    /** The column is sorted by: its arrow shows and points the sort direction. */
    active?: boolean;
    /** `asc` (default, arrow up) or `desc` (arrow down). */
    direction?: "asc" | "desc";
    /** The column title, already translated. */
    children?: React.ReactNode;
    /** Class on the button (layout only). */
    className?: string;
}

/** The sort button in a head cell. Pair it with the cell's `sortDirection` so the sort is announced. */
export const TableSortLabel = React.forwardRef<HTMLButtonElement, TableSortLabelProps>(function TableSortLabel(props, ref) {
    const { active = false, direction = "asc", className, children, type = "button", ...buttonProps } = props;
    return (
        <button {...buttonProps} ref={ref} type={type} className={cx(styles.sortLabel, className)} data-active={active ? "" : undefined}>
            {children}
            <Icon name={direction === "desc" ? "arrow_downward" : "arrow_upward"} size="sm" className={styles.sortIcon} />
        </button>
    );
});

TableSortLabel.displayName = "TableSortLabel";
