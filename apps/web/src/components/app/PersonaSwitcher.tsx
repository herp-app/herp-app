import type { AvatarProps } from "@mui/material";
import type {IPersona} from "herp-types";
import { Stack, Tooltip, styled, Badge, Box } from "@mui/material";
import AvatarUnstyled from "@mui/material/Avatar";
import Icon from "../../ui/Icon";
import useConfiguration from "../../utils/useConfiguration"
import {grey} from '@mui/material/colors';
import * as Colors from '@mui/material/colors';
import { useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { personaAtom, setPersonaAtom } from "../../app/AppContext";
import { menusAtom } from "../menus/MenuContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { addNotificationAtom } from "../notifications/NotificationContext";
import { useT } from "../translation/Translation";
import { resolvePersonaColor } from "../../utils/helper";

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
    const {go} = useTabNavigate();
    const notify = useSetAtom(addNotificationAtom);

    // Auto-select the first persona for fresh users so they see a menu
    // and can start working instead of staring at an empty UI.
    useEffect(() => {
        if (!activePersona && personas && personas.length > 0) {
            persistPersona(personas[0]);
        }
    }, [activePersona, personas, persistPersona]);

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
        const personaMenu = menus.find(menu => menu._hid === persona.primaryMenu);
        if (personaMenu) {
            go(personaMenu);
        }
    }

    return <Stack direction="row" spacing={1}>
         {[...(personas ?? [])].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0)).map(persona => {
            
            return <Tooltip title={t(persona.label)} key={persona.name}>
                <Box>
                    {persona.name === activePersona?.name && <StyledBadge
                        overlap="circular"
                        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                        variant="dot"
                    >
                        <Avatar color={persona.color} onClick={() => setPersona(persona)}>
                            <Icon>{persona.icon}</Icon>
                        </Avatar>
                    </StyledBadge>}
                    {persona.name !== activePersona?.name && <Avatar color={persona.color} onClick={() => setPersona(persona)}>
                        <Icon>{persona.icon}</Icon>
                    </Avatar>}
                </Box>
            </Tooltip>;
        })}
    </Stack>
}