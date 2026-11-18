import type {IMenu, IPersona} from "herp-types";
import type { CSSProperties, MouseEvent } from "react";
import { Avatar, Chip, Icon, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Skeleton, Tooltip, resolveAccentColor } from "herp-ui";
import useConfiguration from "../../utils/useConfiguration"
import { useCallback, useEffect, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { personaAtom, setPersonaAtom } from "../../app/AppContext";
import { menusAtom } from "../menus/MenuContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { useActiveTab } from "../../app/tabs/TabContext";
import { addNotificationAtom } from "../notifications/NotificationContext";
import { useT } from "../translation/Translation";
import { getHid } from "../../utils/helper";
import styles from "./PersonaSwitcher.module.css";

/**
 * @file Persona (workspace) switcher of the app bar on herp-ui: the active persona as a pill in a
 * tint of its colour with its avatar and name (weight 500, the menu's selected rule), the others as
 * 24px avatars named by a tooltip (designer, 2026-11-06). Activating one navigates to its primary
 * menu; the active persona follows the tab's current menu. A right-click on a persona opens a menu
 * with "Open in new tab" / "Open in split".
 */

/** The CSS colour of a persona colour: the fill of its accent (MUI names map onto accents), else the value (hex). */
export function personaColorValue(color: string | undefined): string {
    if (!color) return "var(--herp-color-accent-grey-fill)";
    const accent = resolveAccentColor(color);
    return accent ? `var(--herp-color-accent-${accent}-fill)` : color;
}

export default function PersonaSwitcher() {
    const t = useT();
    const {data: personas, isLoading} = useConfiguration<Array<IPersona>>("/personas");
    const persistPersona = useSetAtom(setPersonaAtom);
    const activePersona = useAtomValue(personaAtom);
    const menus = useAtomValue(menusAtom);
    const {go, openInNewTab, openInSplit} = useTabNavigate();
    const notify = useSetAtom(addNotificationAtom);

    // Auto-select the first persona for fresh users so they see a menu
    // and can start working instead of staring at an empty UI.
    useEffect(() => {
        if (!activePersona && personas && personas.length > 0) {
            persistPersona(personas[0]);
        }
    }, [activePersona, personas, persistPersona]);

    // Per-tab persona sync. When the active tab changes — be it across
    // split panes or via tab-switch within a single pane — restore the
    // persona the tab belongs to. Uses the explicit `personaHid` snapshot
    // first (set by useTabNavigate at dispatch time); falls back to
    // walking the active menu's parent chain up to the root and matching
    // that root against `persona.primaryMenu`, so tabs created BEFORE
    // this snapshot field existed (and any in-flight tab that didn't go
    // through useTabNavigate) still sync correctly.
    const activeTab = useActiveTab();
    const activeMenuHid = activeTab?.navStack[activeTab.navStack.length - 1]?.menuHid;
    useEffect(() => {
        if (!personas || !activeTab) return;

        const explicitHid = activeTab.personaHid;
        let targetPersona: IPersona | undefined = explicitHid
            ? personas.find(p => getHid(p._hid) === explicitHid)
            : undefined;

        // Fallback: walk the menu tree up from the tab's current entry to
        // find the root menu, then match against persona.primaryMenu.
        if (!targetPersona && activeMenuHid) {
            let current: IMenu | undefined = menus.find(m => m._hid === activeMenuHid);
            while (current) {
                const match = personas.find(p => p.primaryMenu === current!._hid);
                if (match) {
                    targetPersona = match;
                    break;
                }
                if (!current.parent) break;
                const parentHid: string = current.parent;
                current = menus.find(m => m._hid === parentHid);
            }
        }

        if (!targetPersona) return;
        if (getHid(activePersona?._hid) === getHid(targetPersona._hid)) return;
        persistPersona(targetPersona);
    }, [activeTab, activeMenuHid, personas, menus, activePersona, persistPersona]);

    // Apply the persona switch's side effects (activate persona + warn
    // when leaving administration) without performing any navigation —
    // useful when the navigation is to be done into a new tab / pane
    // and the caller already has the navigation handle.
    const applyPersonaSelection = useCallback((persona: IPersona) => {
        persistPersona(persona);
    }, [activePersona, notify, persistPersona]);

    if (isLoading) {
        return <div className={styles.row} aria-busy="true">
            {[1, 2, 3].map(key => <Skeleton key={key} variant="circular" width={24} height={24} />)}
        </div>;
    }

    // persistPersona's atom update isn't visible synchronously inside
    // the same event handler — useTabNavigate's useAtomValue(personaAtom)
    // captures the previous persona until the next render. Pass the new
    // persona explicitly so the navigation dispatch tags the tab with the
    // persona the user just selected, not the one they're leaving.
    const setPersona = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            go(personaMenu, undefined, { personaHid: getHid(persona._hid) || undefined });
        }
    }

    const openPersonaInNewTab = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            openInNewTab(personaMenu, { personaHid: getHid(persona._hid) || undefined });
        }
    }

    const openPersonaInSplit = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            openInSplit(personaMenu, { personaHid: getHid(persona._hid) || undefined });
        }
    }

    return <div className={styles.row}>
         {[...(personas ?? [])].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0)).map(persona => (
            <PersonaAvatar
                key={persona.name}
                persona={persona}
                active={persona.name === activePersona?.name}
                label={t(persona.label)}
                onClick={() => setPersona(persona)}
                onOpenInNewTab={() => openPersonaInNewTab(persona)}
                onOpenInSplit={() => openPersonaInSplit(persona)}
            />
        ))}
    </div>
}

/**
 * Single persona avatar (the active one as a pill). A click activates the persona in place; a
 * right-click (or the keyboard's context-menu key, or a long press on touch) opens a menu below it
 * with "Open in new tab" / "Open in split".
 */
type PersonaAvatarProps = {
    persona: IPersona;
    active: boolean;
    label: string;
    onClick: () => void;
    onOpenInNewTab: () => void;
    onOpenInSplit: () => void;
};

function PersonaAvatar(props: PersonaAvatarProps) {
    const { persona, active, label, onClick, onOpenInNewTab, onOpenInSplit } = props;
    const [menuOpen, setMenuOpen] = useState(false);
    const t = useT();
    // The anchor lives in state (callback ref) so the menu follows the element even if it is
    // remounted; the tooltip is disabled, not emptied, while the menu is open, because an empty
    // title makes Tooltip render its child alone, which remounts the span (menu at the top left).
    const [anchorEl, setAnchorEl] = useState<HTMLSpanElement | null>(null);

    const icon = <Icon name={persona.icon || "person"} size="sm" />;
    const triggerProps = {
        onClick,
        onContextMenu: (event: MouseEvent) => {
            event.preventDefault();
            setMenuOpen(true);
        },
    };

    return <>
        {active
            // The active persona: a pill in a tint of its colour, avatar and name.
            ? <span ref={setAnchorEl} className={styles.anchor} {...triggerProps}>
                <Chip
                    className={styles.active}
                    style={{ "--persona-color": personaColorValue(persona.color) } as CSSProperties}
                    size="medium"
                    label={label}
                    avatar={<Avatar size="small" color={persona.color}>{icon}</Avatar>}
                    onClick={() => undefined}
                    aria-current="true"
                />
            </span>
            : <Tooltip title={label} disabled={menuOpen}>
                <span ref={setAnchorEl} className={styles.anchor} {...triggerProps}>
                    <IconButton size="small" aria-label={label} className={styles.avatarButton}>
                        <Avatar size="small" color={persona.color}>{icon}</Avatar>
                    </IconButton>
                </span>
            </Tooltip>}
        <Menu open={menuOpen} anchorEl={anchorEl} onClose={() => setMenuOpen(false)} aria-label={label}>
            <MenuItem onClick={onOpenInNewTab}>
                <ListItemIcon><Icon name="open_in_new" size="md" /></ListItemIcon>
                <ListItemText>{t("Open in new tab")}</ListItemText>
            </MenuItem>
            <MenuItem onClick={onOpenInSplit}>
                <ListItemIcon><Icon name="vertical_split" size="md" /></ListItemIcon>
                <ListItemText>{t("Open in split")}</ListItemText>
            </MenuItem>
        </Menu>
    </>;
}
