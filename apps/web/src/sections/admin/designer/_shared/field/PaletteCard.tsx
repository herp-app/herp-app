import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import type { ReactElement, ReactNode } from 'react';
import { Text } from 'herp-ui';
import styles from './PaletteCard.module.css';

/**
 * @file The card of every designer palette (layout elements, entity fields, field types, embedded
 * layouts, standalone elements): an optional icon, the label and a short description, grabbed to
 * drag. It answers the width of the palette (a container query, the palette panel is the container):
 * narrow, the icon sits above the label and the description is left out (designer, 2026-11-26).
 */

type Props = {
    /** Drop-target ref of `useDraggable`. */
    dragRef: (element: HTMLElement | null) => void;
    /** `useDraggable`'s listeners and attributes; left out while disabled. */
    listeners?: DraggableSyntheticListeners;
    attributes?: DraggableAttributes;
    /** A small icon before the label. */
    icon?: ReactNode;
    label: ReactNode;
    /** One line under the label (the field type, a description); hidden in a narrow palette. */
    description?: ReactNode;
    /** Dimmed and not grabbable (e.g. already placed). */
    disabled?: boolean;
    /** While its drag runs. */
    dragging?: boolean;
};

export function PaletteCard({ dragRef, listeners, attributes, icon, label, description, disabled = false, dragging = false }: Props): ReactElement {
    return (
        <div
            ref={dragRef}
            {...(disabled ? {} : { ...listeners, ...attributes })}
            className={styles.card}
            data-disabled={disabled ? '' : undefined}
            data-dragging={dragging ? '' : undefined}
        >
            {icon && <span className={styles.icon}>{icon}</span>}
            <span className={styles.text}>
                <Text variant="subtitle2">{label}</Text>
                {description && <Text variant="caption" color="muted" className={styles.description}>{description}</Text>}
            </span>
        </div>
    );
}
