import type { IMenu, IMenuAction, IPersona } from 'herp-types';
import { Box, Chip, Paper } from '@mui/material';
import { useDroppable } from '@dnd-kit/core';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PersonIcon from '@mui/icons-material/Person';
import MenuIcon from '@mui/icons-material/Menu';
import BoltIcon from '@mui/icons-material/Bolt';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';

/**
 * @file Bottom bar of the menu designer: add menu, action or persona, and a delete drop zone.
 */

function DeleteDropZone() {
    const { isOver, setNodeRef } = useDroppable({ id: 'delete-zone' });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 1,
                p: 1.5,
                border: '2px dashed',
                borderColor: isOver ? 'error.main' : 'divider',
                borderRadius: 1,
                bgcolor: isOver ? 'error.light' : 'transparent',
                color: isOver ? 'error.contrastText' : 'text.secondary',
                transition: 'all 0.2s ease',
                minWidth: 120,
            }}
        >
            <DeleteOutlineIcon fontSize="small" />
            <T>Delete</T>
        </Box>
    );
}

export default function MenuDesignerBottomBar() {
    const dispatch = useMenuDesignerDispatch();
    const { selectedPersonaId, selectedMenuId, personas, menus } = useMenuDesignerState();

    const nextNumber = (baseLabel: string, items: Array<{ label?: string }>) => {
        let n = 1;
        const existing = new Set(items.map(i => i.label));
        while (existing.has(`${baseLabel} ${n}`)) n++;
        return n;
    };

    const addNewMenu = () => {
        const selectedPersona = personas.find(p => p._hid === selectedPersonaId);
        if (!selectedPersona) return;

        const timestamp = Date.now().toString(36);
        const n = nextNumber("New Menu Item", menus);
        const newMenu: IMenu = {
            _hid: `Menu.new-${timestamp}`,
            type: "menu",
            bundle: "",
            name: `newMenuItem${n}`,
            label: `New Menu Item ${n}`,
            icon: "article",
            parent: selectedPersona.primaryMenu.toString(),
            weight: 999,
            action: { _hid: "" } as IMenuAction,
        };

        dispatch({ type: "MENU_ADD", menu: newMenu });
        dispatch({ type: "SELECT_MENU", id: getHid(newMenu._hid) });
    };

    const addNewAction = () => {
        if (!selectedMenuId) return;

        // If the selected menu is itself an action, add sibling (same parent)
        const selected = menus.find(m => m._hid === selectedMenuId);
        const actionParent = selected?.hiddenInLeftSidebar ? selected.parent : selectedMenuId;
        if (!actionParent) return;

        const timestamp = Date.now().toString(36);
        const n = nextNumber("New Action", menus);
        const newAction: IMenu = {
            _hid: `Menu.new-${timestamp}`,
            type: "menu",
            bundle: "",
            name: `newAction${n}`,
            label: `New Action ${n}`,
            icon: "bolt",
            parent: actionParent,
            weight: 999,
            hiddenInLeftSidebar: true,
            action: { _hid: "" } as IMenuAction,
        };

        dispatch({ type: "MENU_ADD", menu: newAction });
        dispatch({ type: "SELECT_MENU", id: getHid(newAction._hid) });
    };

    const addNewPersona = () => {
        const timestamp = Date.now().toString(36);
        const n = nextNumber("New Persona", personas);
        const primaryMenuId = `Menu.new-${timestamp}`;
        const newPersona: IPersona = {
            _hid: `Persona.new-${timestamp}`,
            type: "persona",
            bundle: "",
            name: `personaNewPersona${n}`,
            label: `New Persona ${n}`,
            icon: "person",
            color: "#1976d2",
            primaryMenu: primaryMenuId,
            weight: personas.length,
        } as IPersona;

        const rootMenu: IMenu = {
            _hid: primaryMenuId,
            type: "menu",
            bundle: newPersona.bundle,
            name: `${newPersona.name}`,
            label: newPersona.label,
            weight: 0,
            action: { _hid: "" } as IMenuAction,
        };

        dispatch({ type: "MENU_ADD", menu: rootMenu });
        dispatch({ type: "PERSONA_ADD", persona: newPersona });
        dispatch({ type: "SELECT_PERSONA", id: getHid(newPersona._hid) });
    };

    return (
        <Paper
            elevation={2}
            sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                px: 2,
                py: 1,
                borderTop: 1,
                borderColor: 'divider',
            }}
        >
            <DeleteDropZone />

            <Box sx={{ display: 'flex', gap: 1 }}>
                <Chip
                    icon={<PersonIcon />}
                    label={<T>Add Persona</T>}
                    onClick={addNewPersona}
                    variant="outlined"
                    clickable
                    sx={{ '& .MuiChip-icon': { ml: 0.5 } }}
                />
                <Chip
                    icon={<MenuIcon />}
                    label={<T>Add Menu Item</T>}
                    onClick={addNewMenu}
                    disabled={!selectedPersonaId}
                    variant="outlined"
                    clickable
                    sx={{ '& .MuiChip-icon': { ml: 0.5 } }}
                />
                <Chip
                    icon={<BoltIcon />}
                    label={<T>Add Action</T>}
                    onClick={addNewAction}
                    disabled={!selectedMenuId}
                    variant="outlined"
                    clickable
                    sx={{ '& .MuiChip-icon': { ml: 0.5 } }}
                />
            </Box>
        </Paper>
    );
}
