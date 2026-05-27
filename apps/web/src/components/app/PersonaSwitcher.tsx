import type { AvatarProps } from "@mui/material";
import type {IMenu, IPersona} from "herp-types";
import { Stack, Tooltip, styled, Badge, Box, ClickAwayListener, Portal } from "@mui/material";
import AvatarUnstyled from "@mui/material/Avatar";
import Icon from "../../ui/Icon";
import useConfiguration from "../../utils/useConfiguration"
import {grey} from '@mui/material/colors';
import * as Colors from '@mui/material/colors';
import { useCallback, useEffect, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { personaAtom, setPersonaAtom } from "../../app/AppContext";
import { menusAtom } from "../menus/MenuContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { useActiveTab } from "../../app/tabs/TabContext";
import { addNotificationAtom } from "../notifications/NotificationContext";
import { useT } from "../translation/Translation";
import { resolvePersonaColor } from "../../utils/helper";
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VerticalSplitIcon from '@mui/icons-material/VerticalSplit';

const colors = Colors as {[key: string]: {[key: string | number]: string}}

interface AvatarP extends AvatarProps {
    color: string;
  }

  const Avatar = styled(AvatarUnstyled, {
    shouldForwardProp: (prop) => prop !== 'color' 
})<AvatarP>(({ theme, color }) => {
    const resolvedColor = resolvePersonaColor(color, theme.palette.mode, theme.palette);

    return {
        backgroundColor: resolvedColor,
        color: theme.palette.mode === "dark" ? grey[100] : grey[100],
        cursor: "pointer",
    };
});

const StyledBadge = styled(Badge)(({ theme }) => ({
    '& .MuiBadge-badge': {
        backgroundColor:  theme.palette.mode === "dark" ? grey[100] : grey[500],
        color: theme.palette.mode === "dark" ? grey[100] : grey[500],
        boxShadow: `0 0 0 2px ${theme.palette.background.paper}`,
        transform: "translate(-125%, 125%)",
        '&::after': {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            // animation: 'ripple 1.2s infinite ease-in-out',
            border: '1px solid currentColor',
            content: '""',
         },
    },
    '@keyframes ripple': {
        '0%': {
            transform: 'scale(.8)',
            opacity: 1,
        },
        '100%': {
            transform: 'scale(2.4)',
            opacity: 0,
        },
    },
  }));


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
            ? personas.find(p => p._hid?.toString() === explicitHid)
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
        if (activePersona?._hid?.toString() === targetPersona._hid?.toString()) return;
        persistPersona(targetPersona);
    }, [activeTab, activeMenuHid, personas, menus, activePersona, persistPersona]);

    // Apply the persona switch's side effects (activate persona + warn
    // when leaving administration) without performing any navigation —
    // useful when the navigation is to be done into a new tab / pane
    // and the caller already has the navigation handle.
    const applyPersonaSelection = useCallback((persona: IPersona) => {
        persistPersona(persona);
        if (activePersona && activePersona.name === "administration" && persona !== activePersona) {
            notify({
                title: "You are leaving administration",
                message: "Reload to get your latest changes visible?",
                severity: "info",
                actions: [
                    {
                        label: "Reload",
                        onClick: (id, close) => { window.location.reload();}
                    },
                    {
                        label: "No",
                        onClick: (id, close) => {close(); }
                    }
                ]
            });
        }
    }, [activePersona, notify, persistPersona]);

    if (isLoading) {
        return <Stack direction="row" spacing={1}>
        {[1, 2, 3].map(persona => {
           return <Avatar color={"grey"} key={persona}>
                <br />
            </Avatar>
       })}
   </Stack>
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
            go(personaMenu, undefined, { personaHid: persona._hid?.toString() });
        }
    }

    const openPersonaInNewTab = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            openInNewTab(personaMenu, { personaHid: persona._hid?.toString() });
        }
    }

    const openPersonaInSplit = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            openInSplit(personaMenu, { personaHid: persona._hid?.toString() });
        }
    }

    return <Stack direction="row" spacing={1}>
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
    </Stack>
}


/**
 * Single persona avatar with an action-menu that pops below it on
 * long-press (mousedown 2s) or hover (2s). Two mini-circles offer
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

const LONG_PRESS_MS = 2000;
const HOVER_DELAY_MS = 2000;

function PersonaAvatar(props: PersonaAvatarProps) {
    const { persona, active, label, onClick, onOpenInNewTab, onOpenInSplit } = props;
    const [menuOpen, setMenuOpen] = useState(false);
    const [avatarRect, setAvatarRect] = useState<DOMRect | null>(null);
    const avatarRef = useRef<HTMLDivElement>(null);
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

    // Snapshot the avatar's viewport rect when the menu opens so the
    // portalled action circles can be positioned with `position: fixed`.
    // The portal sidesteps the parent's stacking context (the MUI
    // Tooltip portal would otherwise paint over the circles) and stops
    // the menu from inflating the avatar row's height.
    const captureRect = () => {
        if (avatarRef.current) {
            setAvatarRect(avatarRef.current.getBoundingClientRect());
        }
    };

    const openMenu = () => {
        captureRect();
        setMenuOpen(true);
    };

    const scheduleClose = () => {
        clearClose();
        // Small grace window so the user can move the mouse from the
        // avatar onto a portalled action circle without the menu
        // closing in between — the portal renders outside the avatar's
        // DOM subtree, so a direct mouseleave on the avatar fires even
        // when the cursor lands on a circle next.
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

    const avatar = active
        ? <StyledBadge
            overlap="circular"
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            variant="dot"
        >
            <Avatar color={persona.color}>
                <Icon>{persona.icon}</Icon>
            </Avatar>
        </StyledBadge>
        : <Avatar color={persona.color}>
            <Icon>{persona.icon}</Icon>
        </Avatar>;

    return (
        <ClickAwayListener onClickAway={() => setMenuOpen(false)}>
            <Box sx={{ position: "relative" }}>
                <Tooltip
                    title={label}
                    // Suppress the avatar's hover tooltip while the
                    // action menu is open — otherwise the tooltip popper
                    // would paint over the action circles.
                    disableHoverListener={menuOpen}
                    open={menuOpen ? false : undefined}
                >
                    <Box
                        ref={avatarRef}
                        onClick={handleClick}
                        onMouseDown={handleMouseDown}
                        onMouseUp={handleMouseUp}
                        onMouseEnter={handleAvatarMouseEnter}
                        onMouseLeave={handleAvatarMouseLeave}
                    >
                        {avatar}
                    </Box>
                </Tooltip>
                {menuOpen && avatarRect && (
                    <Portal>
                        <Box
                            onMouseEnter={clearClose}
                            onMouseLeave={scheduleClose}
                            sx={{
                                position: "fixed",
                                // Tuck the action row right against the
                                // avatar's bottom edge (slight overlap
                                // matches the reference mockup) and
                                // center horizontally on the avatar.
                                top: avatarRect.bottom - 4,
                                left: avatarRect.left + avatarRect.width / 2,
                                transform: "translateX(-50%)",
                                display: "flex",
                                flexDirection: "row",
                                gap: 1.5,
                                zIndex: (theme) => theme.zIndex.tooltip + 2,
                            }}
                        >
                            <Avatar
                                color={persona.color}
                                sx={{ width: 28, height: 28, cursor: "pointer" }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    clearClose();
                                    setMenuOpen(false);
                                    onOpenInNewTab();
                                }}
                            >
                                <OpenInNewIcon sx={{ fontSize: 16 }} />
                            </Avatar>
                            <Avatar
                                color={persona.color}
                                sx={{ width: 28, height: 28, cursor: "pointer" }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    clearClose();
                                    setMenuOpen(false);
                                    onOpenInSplit();
                                }}
                            >
                                <VerticalSplitIcon sx={{ fontSize: 16 }} />
                            </Avatar>
                        </Box>
                    </Portal>
                )}
            </Box>
        </ClickAwayListener>
    );
}