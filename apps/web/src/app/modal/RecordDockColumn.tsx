import type { ReactElement } from 'react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton, Text, Tooltip } from 'herp-ui';
import { useT } from '../../components/translation/Translation';
import { useRecordDock, type RecordDock } from './RecordWindow';
import styles from './RecordDockColumn.module.css';

/**
 * @file The record column of a page (version E of the record window proposal): right of the page,
 * left of its sidebar rail, while a record window is docked (`RecordWindow`). A header with the path of
 * the open records (a deeper record, e.g. a new address of a new customer, stacks on top), a back
 * arrow to the record below, the top record's primary action ("Create", "Update", "Apply") and a close
 * button for the whole column; below it one slot per record, only the top one shown, the others kept
 * mounted so they keep their state. Closing runs every record's guard top-down; a veto keeps the
 * column. In a narrow tab (`overlay`, the phone) the column covers the page and its back arrow leads
 * back to the page, as a tab of its own would (version C).
 */

type Props = {
    /** Beside the page (`false`), covering the page (`"page"`, a narrow tab) or the whole screen
     *  (`"screen"`, the phone app, whose page may be longer than the screen). */
    overlay: false | 'page' | 'screen';
};

export default function RecordDockColumn({ overlay }: Props): ReactElement | null {
    const t = useT();
    const dock = useRecordDock();
    const [busy, setBusy] = useState(false);
    const entriesRef = useRef(dock?.entries ?? []);
    entriesRef.current = dock?.entries ?? [];

    /** Close every record above `targetIndex` (exclusive), asking each one's guard top-down first. */
    const closeDownTo = useCallback(async (targetIndex: number) => {
        if (busy) return;
        setBusy(true);
        try {
            const current = entriesRef.current;
            for (let i = current.length - 1; i > targetIndex; i--) {
                if (await current[i]!.canClose() === false) return;
            }
            for (let i = current.length - 1; i > targetIndex; i--) current[i]!.onClose();
        } finally {
            setBusy(false);
        }
    }, [busy]);

    if (!dock || dock.entries.length === 0) return null;
    const { entries } = dock;
    const top = entries[entries.length - 1]!;
    const closeAll = () => { void closeDownTo(-1); };
    const back = () => { void closeDownTo(entries.length - 2); };
    // On the phone the back arrow always shows: from the first record it leads back to the page.
    const showBack = entries.length > 1 || overlay;

    return (
        <aside
            className={styles.root}
            data-record-dock=""
            data-overlay={overlay || undefined}
            aria-label={top.label}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.defaultPrevented) {
                    event.stopPropagation();
                    back();
                }
            }}
        >
            <div className={styles.header}>
                {showBack && (
                    <Tooltip title={entries.length > 1 ? t('Back') : t('Back to the page')}>
                        <IconButton size="small" aria-label={t('Back')} onClick={back}><Icon name="arrow_back" size="md" /></IconButton>
                    </Tooltip>
                )}
                <Text variant="bodyStrong" noWrap className={styles.path} data-record-dock-path="">
                    {entries.map((entry, index) => (
                        <Fragment key={entry.id}>
                            {index > 0 && <span className={styles.separator} aria-hidden="true"> › </span>}
                            {index < entries.length - 1
                                ? <button type="button" className={styles.crumb} onClick={() => { void closeDownTo(index); }}>{entry.label}</button>
                                : <span>{entry.label}</span>}
                        </Fragment>
                    ))}
                </Text>
                {top.actions}
                {top.showApply && (
                    <Button variant="contained" size="small" onClick={() => top.onApply()}>{top.applyLabel ?? t('Apply')}</Button>
                )}
                {top.showClose && (
                    <Tooltip title={t('Close without applying')}>
                        <IconButton size="small" aria-label={t('Close')} onClick={closeAll}><Icon name="close" size="md" /></IconButton>
                    </Tooltip>
                )}
            </div>
            {entries.map((entry, index) => (
                <RecordSlot key={entry.id} id={entry.id} dock={dock} visible={index === entries.length - 1} />
            ))}
        </aside>
    );
}

/** One record's portal target; hidden while a deeper record is on top, but kept mounted. */
function RecordSlot({ id, dock, visible }: { id: string; dock: RecordDock; visible: boolean }): ReactElement {
    const ref = useRef<HTMLDivElement>(null);
    const { update } = dock;
    useEffect(() => {
        update({ id, container: ref.current });
    }, [id, update]);
    return <div ref={ref} className={styles.slot} hidden={!visible} />;
}
