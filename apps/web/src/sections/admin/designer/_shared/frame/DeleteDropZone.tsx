import { Icon } from 'herp-ui';
import { useDroppable } from '@dnd-kit/core';
import type { ReactElement } from 'react';
import T from '../../../../../components/translation/Translation';
import styles from './DeleteDropZone.module.css';

/**
 * @file The designers' delete drop zone (dnd-kit droppable `delete-zone`): a dashed box with a bin
 * icon and a label; an element dragged over it tints it in the error colours. `grow` lets it fill
 * the row (layout palette, layout bottom bar). Built on herp-ui (handover 10.10).
 */
export function DeleteDropZone({ label = 'Drop here to delete', grow = true }: {
    /** Untranslated label; translated here. */
    label?: string;
    grow?: boolean;
}): ReactElement {
    const { isOver, setNodeRef } = useDroppable({ id: 'delete-zone' });

    return (
        <div
            ref={setNodeRef}
            className={styles.zone}
            data-over={isOver ? '' : undefined}
            data-grow={grow ? '' : undefined}
        >
            <Icon name="delete_outline" size="md" />
            <T>{label}</T>
        </div>
    );
}
