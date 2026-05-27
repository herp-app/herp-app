import type { AvatarProps } from "@mui/material";
import type {IPersona} from "herp-types";
import { Stack, Tooltip, styled, Badge, Box, ClickAwayListener } from "@mui/material";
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

    const setPersona = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            go(personaMenu);
        }
    }

    const openPersonaInNewTab = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            openInNewTab(personaMenu);
        }
    }

    const openPersonaInSplit = (persona: IPersona) => {
        applyPersonaSelection(persona);
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            openInSplit(personaMenu);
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
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

    // Clean up timers if the component unmounts mid-press.
    useEffect(() => () => {
        clearLongPress();
        clearHover();
    }, []);

    const handleMouseDown = () => {
        longPressFiredRef.current = false;
        clearLongPress();
        longPressTimerRef.current = setTimeout(() => {
            longPressFiredRef.current = true;
            setMenuOpen(true);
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

    const handleMouseEnter = () => {
        clearHover();
        // Hover delay only triggers when the menu isn't already open —
        // otherwise re-entering the avatar would re-fire the timer.
        if (menuOpen) return;
        hoverTimerRef.current = setTimeout(() => {
            setMenuOpen(true);
        }, HOVER_DELAY_MS);
    };

    const handleMouseLeave = () => {
        clearHover();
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
            <Box
                sx={{ position: "relative" }}
                onMouseDown={handleMouseDown}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseLeave}
            >
                <Tooltip title={label}>
                    <Box
                        onClick={handleClick}
                        onMouseEnter={handleMouseEnter}
                    >
                        {avatar}
                    </Box>
                </Tooltip>
                {menuOpen && (
                    <Stack
                        direction="column"
                        spacing={1}
                        sx={{
                            position: "absolute",
                            top: "calc(100% + 8px)",
                            left: "50%",
                            transform: "translateX(-50%)",
                            zIndex: (theme) => theme.zIndex.tooltip,
                            alignItems: "center",
                        }}
                    >
                        <Tooltip title="Open in new tab" placement="right">
                            <Avatar
                                color={persona.color}
                                sx={{ width: 28, height: 28, cursor: "pointer" }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setMenuOpen(false);
                                    onOpenInNewTab();
                                }}
                            >
                                <OpenInNewIcon sx={{ fontSize: 16 }} />
                            </Avatar>
                        </Tooltip>
                        <Tooltip title="Open in new pane" placement="right">
                            <Avatar
                                color={persona.color}
                                sx={{ width: 28, height: 28, cursor: "pointer" }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setMenuOpen(false);
                                    onOpenInSplit();
                                }}
                            >
                                <VerticalSplitIcon sx={{ fontSize: 16 }} />
                            </Avatar>
                        </Tooltip>
                    </Stack>
                )}
            </Box>
        </ClickAwayListener>
    );
}