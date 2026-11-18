import * as React from "react";
import {
    Checkbox,
    Icon,
    IconButton,
    Link,
    Skeleton,
    StatusChip,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TablePagination,
    TableRow,
    TableSortLabel,
    Text,
    Tooltip,
} from "../../src";
import { Tile, TileGrid, TileGroup } from "../Tile";
import styles from "./TableSection.module.css";

/**
 * @file Gallery section of the herp-ui Table, after the designer's orders board: the orders table
 * (outlined, sortable columns, a link in the first column, status chips, right-aligned totals, row
 * actions, selection with the page checkbox, paging over 128 sample rows), the sticky head in a
 * fixed-height box, the small size, the single-choice look, loading and empty, and the Checkbox
 * states.
 */

const STATUS_COLOURS: Record<string, string> = {
    "Order created": "primary",
    "In production": "amber",
    "In delivery": "teal",
    Delivered: "green",
    Invoice: "secondary",
    "On hold": "pink",
    Done: "grey",
};

const CUSTOMERS = ["Müller Druckwaren GmbH", "Stadtwerke Kassel", "Bäckerei Krume", "Kunstverein Nordhessen e. V.", "Autohaus Lindner", "Praxis Dr. Weber", "Hotel am Park"];
const STATUSES = Object.keys(STATUS_COLOURS);

interface Order {
    no: string;
    customer: string;
    ref: string;
    status: string;
    delivery: string;
    net: number;
}

const ORDERS: ReadonlyArray<Order> = Array.from({ length: 128 }, (_, index) => {
    const number = 142 - index;
    return {
        no: `2026-${String(number).padStart(4, "0")}`,
        customer: CUSTOMERS[index % CUSTOMERS.length] ?? "",
        ref: index % 3 === 2 ? "—" : `PO-${88213 - index * 17}`,
        status: STATUSES[index % STATUSES.length] ?? "Done",
        delivery: `${String((index % 28) + 1).padStart(2, "0")}.${index % 2 === 0 ? "11" : "10"}.2026`,
        net: Math.round(((index * 7919) % 400000) + 5000) / 100,
    };
});

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

type SortKey = "no" | "customer" | "net";

function OrdersTable() {
    const [page, setPage] = React.useState(0);
    const [rowsPerPage, setRowsPerPage] = React.useState(10);
    const [sort, setSort] = React.useState<{ key: SortKey; direction: "asc" | "desc" }>({ key: "no", direction: "desc" });
    const [selected, setSelected] = React.useState<ReadonlyArray<string>>([]);

    const sorted = React.useMemo(() => {
        const factor = sort.direction === "asc" ? 1 : -1;
        return [...ORDERS].sort((a, b) => (a[sort.key] < b[sort.key] ? -1 : a[sort.key] > b[sort.key] ? 1 : 0) * factor);
    }, [sort]);
    const rows = sorted.slice(page * rowsPerPage, (page + 1) * rowsPerPage);
    const pageNos = rows.map((row) => row.no);
    const pageSelected = pageNos.filter((no) => selected.includes(no)).length;

    const sortBy = (key: SortKey) => {
        setSort((current) => ({ key, direction: current.key === key && current.direction === "asc" ? "desc" : "asc" }));
        setPage(0);
    };
    const toggle = (no: string) => setSelected((current) => (current.includes(no) ? current.filter((item) => item !== no) : [...current, no]));
    const togglePage = () => setSelected((current) => (pageSelected === pageNos.length
        ? current.filter((no) => !pageNos.includes(no))
        : [...current, ...pageNos.filter((no) => !current.includes(no))]));

    const head = (key: SortKey, title: string, align?: "right") => (
        <TableCell align={align} sortDirection={sort.key === key ? sort.direction : false}>
            <TableSortLabel active={sort.key === key} direction={sort.key === key ? sort.direction : "asc"} onClick={() => sortBy(key)}>
                {title}
            </TableSortLabel>
        </TableCell>
    );

    return (
        <div className={styles.stack}>
            <TableContainer variant="outlined">
                <Table className={styles.wide} aria-label="Orders">
                    <TableHead>
                        <TableRow>
                            <TableCell padding="checkbox">
                                <Checkbox
                                    aria-label="Select all on this page"
                                    checked={pageSelected === pageNos.length && pageNos.length > 0}
                                    indeterminate={pageSelected > 0 && pageSelected < pageNos.length}
                                    onCheckedChange={togglePage}
                                />
                            </TableCell>
                            {head("no", "Order number")}
                            {head("customer", "Customer")}
                            <TableCell>Customer order no.</TableCell>
                            <TableCell>Status</TableCell>
                            <TableCell>Delivery date</TableCell>
                            {head("net", "Net total", "right")}
                            <TableCell><span className={styles.visuallyHidden}>Actions</span></TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {rows.map((row) => (
                            <TableRow key={row.no} hover selected={selected.includes(row.no)} onClick={() => toggle(row.no)}>
                                <TableCell padding="checkbox">
                                    <Checkbox
                                        aria-label={`Select order ${row.no}`}
                                        checked={selected.includes(row.no)}
                                        onCheckedChange={() => toggle(row.no)}
                                        onClick={(event) => event.stopPropagation()}
                                    />
                                </TableCell>
                                <TableCell className={styles.nowrap}><Link href="#" underline="hover" onClick={(event) => event.stopPropagation()}>{row.no}</Link></TableCell>
                                <TableCell>{row.customer}</TableCell>
                                <TableCell><Text color="muted">{row.ref}</Text></TableCell>
                                <TableCell><StatusChip label={row.status} color={STATUS_COLOURS[row.status] ?? "grey"} /></TableCell>
                                <TableCell className={styles.nowrap}>{row.delivery}</TableCell>
                                <TableCell align="right" className={styles.nowrap}>{euro.format(row.net)}</TableCell>
                                <TableCell padding="none" align="right" className={styles.actions}>
                                    <Tooltip title="Edit order"><IconButton onClick={(event) => event.stopPropagation()}><Icon name="edit" size="md" /></IconButton></Tooltip>
                                    <Tooltip title="More actions"><IconButton onClick={(event) => event.stopPropagation()}><Icon name="more_vert" size="md" /></IconButton></Tooltip>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
            <TablePagination
                count={ORDERS.length}
                page={page}
                rowsPerPage={rowsPerPage}
                rowsPerPageOptions={[10, 25, 50, 100]}
                onPageChange={(_event, next) => setPage(next)}
                onRowsPerPageChange={(next) => {
                    setRowsPerPage(next);
                    setPage(0);
                }}
            />
            <Text variant="caption" color="muted">{selected.length} selected · a click on a row selects it</Text>
        </div>
    );
}

const FEW = ORDERS.slice(0, 4);

export function TableSection() {
    const [single, setSingle] = React.useState(FEW[1]?.no ?? "");
    return (
        <>
            <TileGroup title="Orders (outlined, sort, select, page)">
                <OrdersTable />
            </TileGroup>
            <TileGroup title="Sticky head, small, single choice, loading, empty">
                <TileGrid>
                    <Tile name="stickyHeader (240px high)">
                        <TableContainer variant="outlined" className={styles.short}>
                            <Table stickyHeader>
                                <TableHead><TableRow><TableCell>Order</TableCell><TableCell>Customer</TableCell></TableRow></TableHead>
                                <TableBody>
                                    {ORDERS.slice(0, 20).map((row) => <TableRow key={row.no} hover><TableCell>{row.no}</TableCell><TableCell>{row.customer}</TableCell></TableRow>)}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Tile>
                    <Tile name="size small">
                        <TableContainer variant="outlined">
                            <Table size="small">
                                <TableHead><TableRow><TableCell>Order</TableCell><TableCell align="right">Net total</TableCell></TableRow></TableHead>
                                <TableBody>
                                    {FEW.map((row) => <TableRow key={row.no}><TableCell>{row.no}</TableCell><TableCell align="right">{euro.format(row.net)}</TableCell></TableRow>)}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Tile>
                    <Tile name="single choice (round)" note={`picked: ${single}`}>
                        <TableContainer variant="outlined">
                            <Table>
                                <TableHead><TableRow><TableCell padding="checkbox" /><TableCell>Order</TableCell><TableCell>Customer</TableCell></TableRow></TableHead>
                                <TableBody>
                                    {FEW.map((row) => (
                                        <TableRow key={row.no} hover selected={single === row.no} onClick={() => setSingle(row.no)}>
                                            <TableCell padding="checkbox">
                                                <Checkbox shape="round" aria-label={`Pick order ${row.no}`} checked={single === row.no} onCheckedChange={() => setSingle(row.no)} onClick={(event) => event.stopPropagation()} />
                                            </TableCell>
                                            <TableCell>{row.no}</TableCell>
                                            <TableCell>{row.customer}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Tile>
                    <Tile name="loading">
                        <TableContainer variant="outlined">
                            <Table>
                                <TableHead><TableRow><TableCell>Order</TableCell><TableCell>Customer</TableCell></TableRow></TableHead>
                                <TableBody>
                                    {[0, 1, 2].map((index) => <TableRow key={index}><TableCell><Skeleton variant="text" /></TableCell><TableCell><Skeleton variant="text" /></TableCell></TableRow>)}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Tile>
                    <Tile name="empty">
                        <TableContainer variant="outlined">
                            <Table>
                                <TableHead><TableRow><TableCell>Order</TableCell><TableCell>Customer</TableCell></TableRow></TableHead>
                                <TableBody>
                                    <TableRow><TableCell colSpan={2} align="center" className={styles.empty}><Text color="muted">No entries available</Text></TableCell></TableRow>
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Tile>
                </TileGrid>
            </TileGroup>
            <TileGroup title="Checkbox">
                <TileGrid width="narrow">
                    <Tile name="off"><Checkbox aria-label="Off" /></Tile>
                    <Tile name="on"><Checkbox aria-label="On" defaultChecked /></Tile>
                    <Tile name="indeterminate"><Checkbox aria-label="Some" indeterminate /></Tile>
                    <Tile name="with label"><Checkbox label="Send copy" defaultChecked /></Tile>
                    <Tile name="disabled"><Checkbox aria-label="Disabled" disabled /></Tile>
                    <Tile name="disabled on"><Checkbox aria-label="Disabled on" disabled defaultChecked /></Tile>
                    <Tile name="round"><Checkbox aria-label="Round" shape="round" /></Tile>
                    <Tile name="round on"><Checkbox aria-label="Round on" shape="round" defaultChecked /></Tile>
                </TileGrid>
            </TileGroup>
        </>
    );
}
