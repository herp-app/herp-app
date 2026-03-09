import type { IPersona } from 'herp-types';
import { Avatar, Box, List, ListItemButton, ListItemAvatar, ListItemText, Typography, Tooltip } from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import {
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useTheme } from '@mui/material/styles';
import * as Colors from '@mui/material/colors';
import Icon from '../../../../ui/Icon';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';

const muiColors = Colors as { [key: string]: { [key: string | number]: string } };

function resolvePersonaColor(color: string | undefined, mode: 'light' | 'dark', palette: { primary: { main: string }; secondary: { main: string } }): string {
    if (!color) return Colors.grey[400]!;
    if (color.startsWith('#')) return color;
    const level = mode === 'dark' ? 700 : 300;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[level] ?? Colors.grey[level]!;
    }
}

function SortablePersonaItem({ persona }: { persona: IPersona }) {
    const { selectedPersonaId, personas } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const theme = useTheme();
    const resolvedColor = resolvePersonaColor(persona.color, theme.palette.mode, theme.palette);
    const isLocked = persona.name === 'administration';
    const hid = persona._hid.toString();
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
        isOver,
        active,
    } = useSortable({ id: hid });

    // Highlight when a menu item (not a persona) is dragged over this persona
    const isMenuDragOver = isOver && active && active.id !== hid
        && !personas.some(p => p._hid.toString() === String(active.id));

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <ListItemButton
            ref={setNodeRef}
            style={style}
            {...attributes}
            {...listeners}
            selected={!isLocked && selectedPersonaId === persona._hid}
            onClick={() => { if (!isLocked) dispatch({ type: "SELECT_PERSONA", id: hid }); }}
            sx={{
                borderRadius: 1,
                ...(isLocked && { cursor: 'default', opacity: 0.7 }),
                ...(isMenuDragOver && {
                    bgcolor: 'action.hover',
                    outline: '2px solid',
                    outlineColor: 'primary.main',
                    outlineOffset: -2,
                }),
            }}
        >
            <ListItemAvatar sx={{ minWidth: 36 }}>
                <Avatar sx={{ width: 28, height: 28, bgcolor: resolvedColor, fontSize: 14 }}>
                    <Icon sx={{ fontSize: 16, color: '#fff' }}>{persona.icon}</Icon>
                </Avatar>
            </ListItemAvatar>
            <ListItemText primary={persona.label} sx={{ '& .MuiListItemText-primary': { color: resolvedColor, fontWeight: 500 } }} />
            {isLocked && (
                <Tooltip title="System persona – not editable">
                    <LockIcon sx={{ fontSize: 14, color: 'text.disabled', ml: 0.5 }} />
                </Tooltip>
            )}
        </ListItemButton>
    );
}


export default function MenuDesignerPersonaList() {
    const { personas } = useMenuDesignerState();

    const sortedPersonas = [...personas].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));

    return (
        <Box sx={{ minWidth: 180, borderRight: 1, borderColor: 'divider', height: '100%', overflow: 'auto' }}>
            <Typography variant="subtitle2" sx={{ px: 2, py: 1, color: 'text.secondary' }}>
                <T>Personas</T>
            </Typography>
            <SortableContext items={sortedPersonas.map(p => p._hid.toString())} strategy={verticalListSortingStrategy}>
                <List dense disablePadding>
                    {sortedPersonas.map(persona => (
                        <SortablePersonaItem key={persona._hid.toString()} persona={persona} />
                    ))}
                </List>
            </SortableContext>
        </Box>
    );
}
