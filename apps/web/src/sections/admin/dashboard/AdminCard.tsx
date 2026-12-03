import type { IMenu } from "herp-types";
import type { ReactNode } from "react";
import { useAtomValue } from "jotai";
import { Box, Link, Skeleton, Typography } from "@mui/material";
import { SectionCard } from "herp-ui";
import { menusAtom } from "../../../components/menus/MenuContext";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import { useT } from "../../../components/translation/Translation";

/**
 * @file The card shell of the Admin Overview dashboard's code widgets and the small parts they share:
 * the "manage" link, a count tile, a status dot, a loading list and an empty line.
 */

/**
 * Shared card shell for the Admin Overview dashboard's code widgets: the herp-ui SectionCard (card
 * variant), the same card the configured fieldsets use, so config and code tiles read as one grid.
 * The header action (a "manage" link) sits as the card's meta; a card is as tall as its content,
 * never stretched to its row. The overview rule: a tile shows a compact count
 * / status plus a cross-link, never an embedded management list.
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
    const t = useT();
    return (
        <SectionCard
            title={title}
            icon={icon}
            meta={headerAction}
            collapsible={collapsible}
            defaultOpen={defaultOpen}
            collapseLabel={t("Collapse")}
            expandLabel={t("Expand")}
        >
            {children}
        </SectionCard>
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
                    : <Typography variant="h5" sx={{ lineHeight: 1.1 }}>{value}</Typography>}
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
