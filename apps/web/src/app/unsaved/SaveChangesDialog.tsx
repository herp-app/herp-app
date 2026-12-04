import type { ReactElement } from 'react';
import { useState } from 'react';
import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Icon, Text } from 'herp-ui';
import { useT } from '../../components/translation/Translation';
import { keepable, type UnsavedRecord } from './unsavedModel';
import styles from './SaveChangesDialog.module.css';

/**
 * @file The "Save changes?" question (designer, 2026-12-04, gallery "Unsaved changes (proposal)"): it
 * lists the unsaved records (the page first, the record column's levels below it, indented), each
 * with a tick while there are several (all ticked at first; a record opened on another one is kept
 * only with it: unticking the one below unticks and locks it), and answers Cancel · Don't save ·
 * Save (the ticked ones; "Save 2" while some are unticked, off while none is).
 */

export type SaveChangesAnswer =
    | { kind: 'cancel' }
    | { kind: 'discard' }
    | { kind: 'save'; keep: string[] };

type Props = {
    records: ReadonlyArray<UnsavedRecord>;
    onAnswer: (answer: SaveChangesAnswer) => void;
};

/** The page first, then the column's levels from the bottom up, as they sit on the screen. */
function listOrder(records: ReadonlyArray<UnsavedRecord>): UnsavedRecord[] {
    const rank = (record: UnsavedRecord) => (record.depth === null ? -1 : record.depth);
    return [...records].sort((a, b) => rank(a) - rank(b));
}

export default function SaveChangesDialog({ records, onAnswer }: Props): ReactElement {
    const t = useT();
    const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(records.map((record) => record.id)));
    const listed = listOrder(records);
    const single = records.length === 1;
    const kept = listed.filter((record) => ticked.has(record.id) && keepable(record, records, ticked));
    const toggle = (id: string, on: boolean) => setTicked((current) => {
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next;
    });

    return (
        <Dialog role="alertdialog" open maxWidth="xs" fullWidth>
            <DialogTitle>{t('Save changes?')}</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {single
                        ? t('This is not saved yet:')
                        : t('These $count records are not saved yet. Untick what you do not want to keep:', { $count: records.length })}
                </DialogContentText>
                <ul className={styles.list}>
                    {listed.map((record) => {
                        const locked = !keepable(record, records, ticked);
                        return (
                            <li key={record.id} className={styles.item} data-nested={record.depth !== null && record.depth > 0 ? '' : undefined}>
                                {!single && (
                                    <Checkbox
                                        checked={ticked.has(record.id) && !locked}
                                        disabled={locked}
                                        onCheckedChange={(on) => toggle(record.id, on)}
                                        aria-label={t('Keep $title', { $title: record.title })}
                                    />
                                )}
                                <Icon name={record.depth === null ? 'description' : 'vertical_split'} size="md" className={styles.icon} />
                                <span>
                                    <Text variant="bodyStrong" component="span">{record.title}</Text>
                                    <Text variant="caption" color="muted" component="span" className={styles.detail}>
                                        {locked ? t('only together with the record below') : record.detail}
                                    </Text>
                                </span>
                            </li>
                        );
                    })}
                </ul>
                {!single && (
                    <Text variant="caption" color="muted">
                        {t('The ticked records are saved, the ones in the column first, so they are set in the page.')}
                    </Text>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={() => onAnswer({ kind: 'cancel' })}>{t('Cancel')}</Button>
                <Button color="error" onClick={() => onAnswer({ kind: 'discard' })}>{t("Don't save")}</Button>
                <Button
                    variant="contained"
                    disabled={kept.length === 0}
                    onClick={() => onAnswer({ kind: 'save', keep: kept.map((record) => record.id) })}
                >
                    {single || kept.length === records.length ? t('Save') : t('Save $count', { $count: kept.length })}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
