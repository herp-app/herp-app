import type {IMenu, IPersona} from "herp-types";
import type { CSSProperties } from "react";
import { Avatar, Chip, Icon, IconButton, Popover, Skeleton, Tooltip, resolveAccentColor } from "herp-ui";
import useConfiguration from "../../utils/useConfiguration"
import { useCallback, useEffect, useRef, useState } from "react";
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
 * menu; the active persona follows the tab's current menu. Hovering or pressing an avatar for a
 * second offers "open in new tab" / "open in split" in a popover below it.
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
 * Single persona avatar (the active one as a pill) with an action popover below it on
 * long-press (mousedown 1s) or hover (1s). Two small buttons offer
 * "open in new tab" / "open in new pane"; click-away dismisses.
 *
 * A plain click within the long-press threshold still calls
 * `onClick` (= activate persona + navigate in-place), matching the
 * previous one-tap behaviour.
 */
type PersonaAvatarProps = {
    persona: IPersona;
    active: boolean;
    label: string;
    onClick: () => void;
    onOpenInNewTab: () => void;
    onOpenInSplit: () => void;
};

const LONG_PRESS_MS = 1000;
const HOVER_DELAY_MS = 1000;

function PersonaAvatar(props: PersonaAvatarProps) {
    const { persona, active, label, onClick, onOpenInNewTab, onOpenInSplit } = props;
    const [menuOpen, setMenuOpen] = useState(false);
    const t = useT();
    const avatarRef = useRef<HTMLSpanElement>(null);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressFiredRef = useRef(false);

    const clearLongPress = () => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };
    const clearHover = () => {
        if (hoverTimerRef.current) {
            clearTimeout(hoverTimerRef.current);
            hoverTimerRef.current = null;
        }
    };
    const clearClose = () => {
        if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
            closeTimerRef.current = null;
        }
    };

    // Clean up timers if the component unmounts mid-press.
    useEffect(() => () => {
        clearLongPress();
        clearHover();
        clearClose();
    }, []);

    const openMenu = () => {
        setMenuOpen(true);
    };

    const scheduleClose = () => {
        clearClose();
        // Small grace window so the user can move the mouse from the
        // avatar onto a portalled action circle without the menu
        // closing in between — the popover renders outside the avatar's
        // DOM subtree, so a direct mouseleave on the avatar fires even
        // when the cursor lands on a button next.
        closeTimerRef.current = setTimeout(() => {
            clearHover();
            setMenuOpen(false);
        }, 150);
    };

    const handleMouseDown = () => {
        longPressFiredRef.current = false;
        clearLongPress();
        longPressTimerRef.current = setTimeout(() => {
            longPressFiredRef.current = true;
            openMenu();
        }, LONG_PRESS_MS);
    };

    const handleMouseUp = () => {
        clearLongPress();
    };

    const handleClick = () => {
        // mouseup arrives before the synthetic click; the long-press
        // timer has either already fired (menuOpen=true, ignore click)
        // or it was cancelled within the threshold (treat as plain click).
        if (longPressFiredRef.current) {
            longPressFiredRef.current = false;
            return;
        }
        onClick();
    };

    const handleAvatarMouseEnter = () => {
        clearClose();
        clearHover();
        if (menuOpen) return;
        hoverTimerRef.current = setTimeout(() => {
            openMenu();
        }, HOVER_DELAY_MS);
    };

    const handleAvatarMouseLeave = () => {
        clearHover();
        if (menuOpen) scheduleClose();
    };

    const icon = <Icon name={persona.icon || "person"} size="sm" />;
    const triggerProps = {
        onClick: handleClick,
        onMouseDown: handleMouseDown,
        onMouseUp: handleMouseUp,
        onMouseEnter: handleAvatarMouseEnter,
        onMouseLeave: handleAvatarMouseLeave,
    };

    return <>
        {active
            // The active persona: a pill in a tint of its colour, avatar and name.
            ? <span ref={avatarRef} className={styles.anchor} {...triggerProps}>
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
            : <Tooltip title={menuOpen ? "" : label}>
                <span ref={avatarRef} className={styles.anchor} {...triggerProps}>
                    <IconButton size="small" aria-label={label} className={styles.avatarButton}>
                        <Avatar size="small" color={persona.color}>{icon}</Avatar>
                    </IconButton>
                </span>
            </Tooltip>}
        <Popover open={menuOpen} anchorEl={avatarRef.current} onClose={() => setMenuOpen(false)} placement="bottom" aria-label={label} className={styles.actions}>
            <span className={styles.actionRow} onMouseEnter={clearClose} onMouseLeave={scheduleClose}>
                <Tooltip title={t("Open in new tab")}>
                    <IconButton size="small" aria-label={t("Open in new tab")} onClick={() => { clearClose(); setMenuOpen(false); onOpenInNewTab(); }}>
                        <Icon name="open_in_new" size="sm" />
                    </IconButton>
                </Tooltip>
                <Tooltip title={t("Open in split")}>
                    <IconButton size="small" aria-label={t("Open in split")} onClick={() => { clearClose(); setMenuOpen(false); onOpenInSplit(); }}>
                        <Icon name="vertical_split" size="sm" />
                    </IconButton>
                </Tooltip>
            </span>
        </Popover>
    </>;
}
