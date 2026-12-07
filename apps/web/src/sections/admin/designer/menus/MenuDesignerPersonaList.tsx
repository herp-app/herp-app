import type { IPersona } from 'herp-types';
import type { CSSProperties } from 'react';
import { Avatar, Icon, List, ListItem, ListItemButton, ListItemText, Text, Tooltip } from "herp-ui";
import {
    SortableContext,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import { personaColorValue } from '../../../../components/app/PersonaSwitcher';
import { chipColorOf } from '../../../../utils/colorValue';
import u from "../../../../ui/layout/utils.module.css";
import styles from './MenuDesignerLists.module.css';

/**
 * @file Sortable persona list of the menu designer. Each persona shows in its colour, the same token
 * colour the persona switcher uses (`personaColorValue`, the avatar through `chipColorOf`). Built on
 * the kit List (handover 10.10); a menu item dragged over a persona outlines it.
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
        '--persona-color': resolvedColor,
    } as CSSProperties;

    return (
        <ListItem>
            <ListItemButton
                ref={setNodeRef}
                style={style}
                {...attributes}
                {...listeners}
                className={styles.persona}
                data-locked={isLocked ? '' : undefined}
                data-drop-target={isMenuDragOver ? '' : undefined}
                selected={!isLocked && selectedPersonaId === persona._hid}
                onClick={() => { if (!isLocked) dispatch({ type: "SELECT_PERSONA", id: hid }); }}
            >
                <Avatar size="small" color={chipColorOf(persona.color)}>
                    {persona.icon && <Icon name={persona.icon} size="sm" />}
                </Avatar>
                <ListItemText primary={persona.label} className={styles.personaLabel} />
                {isLocked && (
                    <Tooltip title="System persona – not editable">
                        <Icon name="lock" size="sm" className={styles.lock} />
                    </Tooltip>
                )}
            </ListItemButton>
        </ListItem>
    );
}


export default function MenuDesignerPersonaList() {
    const { personas } = useMenuDesignerState();

    const sortedPersonas = [...personas].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));

    return (
        <div className={`${styles.column} ${styles.columnStart}`}>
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
        </div>
    );
}
