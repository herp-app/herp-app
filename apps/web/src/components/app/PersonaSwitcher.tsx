import type { AvatarProps } from "@mui/material";
import type {IPersona} from "herp-types";
import { Stack, Tooltip, styled, Badge, Box } from "@mui/material";
import AvatarUnstyled from "@mui/material/Avatar";
import Icon from "../../ui/Icon";
import useConfiguration from "../../utils/useConfiguration"
import {grey} from '@mui/material/colors';
import * as Colors from '@mui/material/colors';
import { useAppDispatch, useAppState } from "../../app/AppContext";
import { useMenuState } from "../menus/MenuContext";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { useNotificationDispatch } from "../notifications/NotificationContext";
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
    const dispatch = useAppDispatch();
    const {persona: activePersona} = useAppState();
    const {menus} = useMenuState();
    const {go} = useTabNavigate();
    const notify = useNotificationDispatch();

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
        dispatch({type: "APP_SET_PERSONA", persona});
        if (activePersona && activePersona.name === "administration" && persona !== activePersona) {
            notify({
                type: "NEW", 
                notification: { 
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
                }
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