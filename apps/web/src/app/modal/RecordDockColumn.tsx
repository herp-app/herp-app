import type { ReactElement } from 'react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton, Text, Tooltip } from 'herp-ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { useT } from '../../components/translation/Translation';
import ResizeHandle from '../../ui/resizeHandle/ResizeHandle';
import { setSidebarRightWidthAtom, sidebarRightWidthAtom } from '../AppContext';
import { useRecordDock, type RecordDock } from './RecordWindow';
import { useUnsavedChanges } from '../unsaved/UnsavedChanges';
import styles from './RecordDockColumn.module.css';

/**
 * @file The record column of a page: right of the page, left of its sidebar rail, while a record
 * window is docked (`RecordWindow`). It has a width of its own (`RECORD_COLUMN_DEFAULT_WIDTH` until the
 * person drags its left edge or uses the arrow keys on it, the app's shared `ResizeHandle`; remembered
 * per person for every column; never narrower than its minimum and never leaving the page less than
 * `MIN_PAGE_WIDTH`); the page takes the rest. A header with the path of
 * the open records (a deeper record, e.g. a new address of a new customer, stacks on top), a back
 * arrow to the record below, the top record's primary action ("Create", "Update", "Apply") and a close
 * button for the whole column; below it one slot per record, only the top one shown, the others kept
 * mounted so they keep their state. Closing levels first asks the tab's "Save changes?" question for
 * the unsaved forms in them (`UnsavedChangesProvider`), then runs every record's guard top-down; a
 * Cancel or a veto keeps the column. In a narrow tab (`overlay`, the phone) the column covers the
 * page and its back arrow leads back to the page, as a tab of its own would.
 */

/** Width of the column until a person resizes it, and its smallest width (px). */
export const RECORD_COLUMN_DEFAULT_WIDTH = 440;
export const RECORD_COLUMN_MIN_WIDTH = 360;
/** What the column always leaves to the page (px). */
const MIN_PAGE_WIDTH = 480;
/** The key the width is remembered under (with the sidebar widths). */
const WIDTH_KEY = 'recordColumn';

/** `width` within the column's limits in a page row of `rowWidth` (unknown row width: only the minimum). */
export function clampRecordColumnWidth(width: number, rowWidth: number | undefined): number {
    const max = rowWidth ? Math.max(RECORD_COLUMN_MIN_WIDTH, rowWidth - MIN_PAGE_WIDTH) : Number.POSITIVE_INFINITY;
    return Math.round(Math.max(RECORD_COLUMN_MIN_WIDTH, Math.min(width, max)));
}

type Props = {
    /** Beside the page (`false`), covering the page (`"page"`, a narrow tab) or the whole screen
     *  (`"screen"`, the phone app, whose page may be longer than the screen). */
    overlay: false | 'page' | 'screen';
    /** Width of the page row the column sits in, for its widest width; unknown: no limit. */
    rowWidth?: number;
};

export default function RecordDockColumn({ overlay, rowWidth }: Props): ReactElement | null {
    const t = useT();
    const storedWidth = useAtomValue(sidebarRightWidthAtom)[WIDTH_KEY] ?? RECORD_COLUMN_DEFAULT_WIDTH;
    const setStoredWidth = useSetAtom(setSidebarRightWidthAtom);
    const width = clampRecordColumnWidth(storedWidth, rowWidth);
    const dock = useRecordDock();
    const unsaved = useUnsavedChanges();
    const [busy, setBusy] = useState(false);
    const entriesRef = useRef(dock?.entries ?? []);
    entriesRef.current = dock?.entries ?? [];

    /** Close every record above `targetIndex` (exclusive): ask for their unsaved forms, then each guard top-down. */
    const closeDownTo = useCallback(async (targetIndex: number) => {
        if (busy) return;
        setBusy(true);
        try {
            const staying = entriesRef.current.slice(0, targetIndex + 1).map((entry) => entry.id);
            const closing = entriesRef.current.slice(targetIndex + 1).map((entry) => entry.id);
            const outcome = unsaved
                ? await unsaved.ask((record) => record.dockEntryId !== undefined && closing.includes(record.dockEntryId))
                : 'none';
            if (outcome === 'cancel') return;
            // A saved record may have closed its window meanwhile: close what is still above.
            const current = entriesRef.current.filter((entry) => !staying.includes(entry.id));
            for (let i = current.length - 1; i >= 0; i--) {
                if (await current[i]!.canClose() === false) return;
            }
            for (let i = current.length - 1; i >= 0; i--) current[i]!.onClose();
        } finally {
            setBusy(false);
        }
    }, [busy, unsaved]);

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
            style={overlay ? undefined : { width }}
            aria-label={top.label}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.defaultPrevented) {
                    event.stopPropagation();
                    back();
                }
            }}
        >
            {!overlay && (
                <ResizeHandle
                    edge="left"
                    width={width}
                    label={t('Resize column')}
                    onChange={(next) => setStoredWidth({ key: WIDTH_KEY, width: clampRecordColumnWidth(next, rowWidth) })}
                />
            )}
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
