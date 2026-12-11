import { Icon, LinearProgress, Text } from 'herp-ui';
import { useEffect, useRef, type ReactElement } from 'react';
import T from '../../../../../components/translation/Translation';
import styles from './SaveProgressView.module.css';

/**
 * @file The body shared by the designers' save dialogs (form / display / dashboard and menu): the
 * success note, the save groups with their state and count, the overall bar, and the log stream
 * that scrolls to its newest line. Built on herp-ui (handover 10.10).
 */

export type SaveGroupStatus = 'pending' | 'in-progress' | 'done' | 'error';

export interface SaveProgressGroup {
    key: string;
    /** Already translated or a plain resource name. */
    label: string;
    done: number;
    total: number;
    status: SaveGroupStatus;
}

export interface SaveProgressLogEntry {
    id: number;
    text: string;
    kind: 'info' | 'done' | 'error';
}

const STATUS_ICON: Record<SaveGroupStatus, string> = {
    'pending': 'hourglass_empty',
    'in-progress': 'hourglass_empty',
    'done': 'check_circle',
    'error': 'error',
};

/** One save group: its state icon, name and `done / total`. */
export function SaveGroupRow({ group }: { group: SaveProgressGroup }): ReactElement {
    return (
        <div className={styles.group} data-status={group.status}>
            <Icon name={STATUS_ICON[group.status]} size="md" className={styles.groupIcon} />
            <Text className={styles.groupLabel} variant="body2">{group.label}</Text>
            <Text variant="caption" color="muted">{group.done} / {group.total}</Text>
        </div>
    );
}

export function SaveProgressView({ phase, groups, logs }: {
    /** `idle` (the menu designer before a run) shows like `running`. */
    phase: 'idle' | 'running' | 'done' | 'aborted';
    groups: ReadonlyArray<SaveProgressGroup>;
    logs: ReadonlyArray<SaveProgressLogEntry>;
}): ReactElement {
    const logEnd = useRef<HTMLDivElement | null>(null);
    // Auto-scroll the log to the bottom on new entries.
    useEffect(() => {
        logEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, [logs.length]);

    const totalOps = groups.reduce((sum, group) => sum + group.total, 0);
    const doneOps = groups.reduce((sum, group) => sum + group.done, 0);

    return (
        <>
            {phase === 'done' && (
                <Text className={styles.success} variant="body2">
                    <T>Everything saved successfully.</T>
                </Text>
            )}
            <div className={styles.columns}>
                {/* Left: per-group progress */}
                <div className={styles.groups}>
                    {groups.map((group) => <SaveGroupRow key={group.key} group={group} />)}
                    {groups.length === 0 && (
                        <Text variant="caption" color="muted"><T>Preparing…</T></Text>
                    )}
                    {totalOps > 0 && (
                        <div className={styles.total}>
                            <LinearProgress
                                variant="determinate"
                                value={Math.round((doneOps / totalOps) * 100)}
                                color={phase === 'done' ? 'success' : 'primary'}
                            />
                            <Text variant="caption" color="muted">{doneOps} / {totalOps}</Text>
                        </div>
                    )}
                </div>

                {/* Right: log stream */}
                <div className={styles.log}>
                    {logs.map((entry) => (
                        <div key={entry.id} className={styles.logLine} data-kind={entry.kind}>{entry.text}</div>
                    ))}
                    <div ref={logEnd} />
                </div>
            </div>
        </>
    );
}
