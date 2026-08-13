import type { IMenu } from "herp-types";
import type { ReactNode } from "react";
import { useState } from "react";
import { useAtomValue } from "jotai";
import { Box, Card, Collapse, IconButton, Link, Skeleton, Typography } from "@mui/material";
import ExpandMore from "@mui/icons-material/ExpandMore";
import ChevronRight from "@mui/icons-material/ChevronRight";
import Icon from "../../../ui/Icon";
import { menusAtom } from "../../../components/menus/MenuContext";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { useT } from "../../../components/translation/Translation";

/**
 * Shared card shell for the Admin Overview dashboard's code widgets. Matches the
 * fieldset "card" wrapper the config tiles use (outlined card, titled header,
 * optional collapse), so config and code tiles read as one grid. The overview
 * rule: a tile shows a compact count / status plus a cross-link, never an
 * embedded management list.
 */
export function AdminCard({ title, icon, headerAction, collapsible, defaultOpen = true, children }: {
    title: string;
    icon?: string;
    /** Right-aligned header slot — typically an AdminMenuLink "manage" cross-link. */
    headerAction?: ReactNode;
    collapsible?: boolean;
    defaultOpen?: boolean;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <Card variant="outlined" sx={{ p: 2, height: "100%" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: children && open ? 1.5 : 0 }}>
                {icon && <Icon sx={{ color: "text.secondary" }}>{icon}</Icon>}
                <Typography variant="subtitle1" sx={{ fontWeight: 600, flexGrow: 1, minWidth: 0 }}>{title}</Typography>
                {headerAction}
                {collapsible && (
                    <IconButton size="small" onClick={() => setOpen((o) => !o)} sx={{ color: "text.secondary" }}>
                        {open ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
                    </IconButton>
                )}
            </Box>
            {collapsible ? <Collapse in={open}>{children}</Collapse> : children}
        </Card>
    );
}

/**
 * In-app link to a menu by hid — the overview's cross-reference into a
 * management area. Resolves the menu from the global store and navigates via the
 * standard tab-navigation, like MenuAction but as a plain inline link.
 */
export function AdminMenuLink({ hid, label, variant = "body2" }: { hid: string; label: string; variant?: "body2" | "caption" }) {
    const menus = useAtomValue(menusAtom);
    const { go } = useTabNavigate();
    const menu = menus.find((m) => String(m._hid) === hid) as IMenu | undefined;
    if (!menu) return null;
    return (
        <Link component="button" type="button" underline="hover" variant={variant} onClick={() => go(menu)} sx={{ whiteSpace: "nowrap" }}>
            {label}
        </Link>
    );
}

/**
 * A single KPI row: a big count with a label, and an optional "manage" link
 * beneath it. `value` is undefined while loading (shows a skeleton).
 */
export function KpiStat({ value, label, sub, manageHid, manageLabel }: {
    value: number | undefined;
    label: string;
    /** Optional secondary line (e.g. "3 online"). */
    sub?: ReactNode;
    manageHid?: string;
    manageLabel?: string;
}) {
    const t = useT();
    return (
        <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
                {value === undefined
                    ? <Skeleton width={36} height={34} />
                    : <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.1 }}>{value}</Typography>}
                <Typography variant="body2" color="text.secondary">{t(label)}</Typography>
            </Box>
            {sub && <Typography variant="caption" color="text.secondary" component="div">{sub}</Typography>}
            {manageHid && manageLabel && <AdminMenuLink hid={manageHid} label={t(manageLabel)} variant="caption" />}
        </Box>
    );
}

/** A small colored status dot (health / severity). */
export function StatusDot({ color }: { color: string }) {
    return <Box component="span" sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: color, flexShrink: 0, display: "inline-block" }} />;
}

/** A vertical stack of skeleton rows for a loading quick-list. */
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
    return <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={20} />)}</Box>;
}

/** Muted "nothing to show" line for an empty quick-list. */
export function EmptyLine({ text }: { text: string }) {
    const t = useT();
    return <Typography variant="body2" color="text.secondary">{t(text)}</Typography>;
}
