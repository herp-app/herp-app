import type { IPersona } from 'herp-types';
import { Text } from "herp-ui";
import { Avatar, Box, List, ListItemButton, ListItemAvatar, ListItemText, Tooltip } from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import {
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Icon from '../../../../ui/Icon';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import { personaColorValue } from '../../../../components/app/PersonaSwitcher';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Sortable persona list of the menu designer. Each persona shows in its colour, the same token
 * colour the persona switcher uses (`personaColorValue`).
 */

function SortablePersonaItem({ persona }: { persona: IPersona }) {
    const { selectedPersonaId, personas } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const resolvedColor = personaColorValue(persona.color);
    const isLocked = persona.name === 'administration';
    const hid = getHid(persona._hid);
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
        && !personas.some(p => getHid(p._hid) === String(active.id));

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
            <Text className={`${u.px2} ${u.py1}`} variant="subtitle2" color="muted">
                <T>Personas</T>
            </Text>
            <SortableContext items={sortedPersonas.map(p => getHid(p._hid))} strategy={verticalListSortingStrategy}>
                <List dense disablePadding>
                    {sortedPersonas.map(persona => (
                        <SortablePersonaItem key={getHid(persona._hid)} persona={persona} />
                    ))}
                </List>
            </SortableContext>
        </Box>
    );
}
