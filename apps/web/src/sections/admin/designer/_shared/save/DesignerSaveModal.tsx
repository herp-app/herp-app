// The kit has no Radio yet (README status: open), so the "Next steps" choice stays MUI for now.
import { FormControlLabel, Radio, RadioGroup } from '@mui/material';
import { Alert, AlertTitle, Button, Text } from "herp-ui";
import { useEffect, useMemo, useRef, useState } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import { Modal } from '../../../../../app/modal/Modal';
import { useDesignerSave, type SaveProgressEvent } from './DesignerSave';
import { useFieldMigrationDecisions } from './fieldMigration/useFieldMigrationDecisions';
import {
    SAVE_ORDER, type ResourceType, type SaveResult,
} from './references';
import { SaveProgressView, type SaveProgressGroup } from './SaveProgressView';
import dialog from './SaveDialog.module.css';

/**
 * @file Save dialog of the form, display and dashboard designers: runs the save, shows its progress
 * (shared `SaveProgressView`), asks to ignore or stop on an error (kit Alert) and offers the next
 * steps after success. Built on herp-ui (handover 10.10) except the next-steps radios.
 */

/**
 * Action offered after a successful save (e.g. "Create menu point for this
 * form"). The user picks one — or the default "no action" — then clicks
 * Done. The action's implementation is the host's responsibility; the modal
 * only renders + invokes it.
 */
export interface SaveAction {
    id: string;
    label: string;
    description?: string;
    /** Determines whether the action should appear in the post-save chooser.
     *  Receives the list of save results so the action can gate on what
     *  actually happened (e.g. only offer "create menu point" if a form was
     *  created/updated). */
    isAvailable: (results: SaveResult[]) => boolean;
    /** Run when the user picks this action and clicks Done. */
    run: (results: SaveResult[]) => Promise<void>;
}

/** Human-readable group label per resource type. */
const GROUP_LABELS: Record<ResourceType, string> = {
    inputWidget: 'Input Widgets',
    displayWidget: 'Display Widgets',
    field: 'Fields',
    entity: 'Entity',
    assetType: 'Asset Types',
    layout: 'Layouts',
    form: 'Forms',
    display: 'Displays',
    dashboard: 'Dashboards',
    view: 'Views',
    layoutEmbedded: 'Embedded Layouts',
    menu: 'Menus',
    workflow: 'Workflows',
};

interface GroupState {
    type: ResourceType;
    total: number;
    done: number;
    status: 'pending' | 'in-progress' | 'done' | 'error';
}

interface LogEntry {
    id: number;
    text: string;
    kind: 'info' | 'done' | 'error';
}

interface ErrorPrompt {
    message: string;
    /** Resolves with the user's decision; the save loop awaits this promise. */
    resolve: (decision: 'ignore' | 'stop') => void;
}

export interface DesignerSaveModalProps {
    open: boolean;
    onClose: () => void;
    /** Optional post-save actions. Filtered by `isAvailable(results)` before
     *  showing the chooser. */
    actions?: SaveAction[];
    /** Called once after the save completed successfully (all groups done).
     *  Receives the SaveResult[] so the host can remap any in-flight tempHids
     *  to their real hids (e.g. canvas placements, layout slot assignments).
     *  Fired before the user closes the modal — close still happens via the
     *  Done button. */
    onSuccess?: (results: SaveResult[]) => void;
    /** The entity whose fields this designer edits, and its bundle — so a field save can ask whether
     *  the entity already holds records before offering to backfill them. Designers that edit no
     *  entity fields (dashboards, workflows) pass neither. */
    entityName?: string;
    entityBundle?: string;
}

export default function DesignerSaveModal({
    open, onClose, actions = [], onSuccess, entityName, entityBundle,
}: DesignerSaveModalProps) {
    const t = useT();
    const { save } = useDesignerSave();
    const { request: onMigrationReview, reviewNode } = useFieldMigrationDecisions();
    const [groups, setGroups] = useState<GroupState[]>([]);
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [errorPrompt, setErrorPrompt] = useState<ErrorPrompt | null>(null);
    const [phase, setPhase] = useState<'running' | 'done' | 'aborted'>('running');
    const [results, setResults] = useState<SaveResult[]>([]);
    const [chosenActionId, setChosenActionId] = useState<string>('');
    const [actionRunning, setActionRunning] = useState(false);
    const startedRef = useRef(false);
    const logIdRef = useRef(0);
    // Stash the latest onSuccess so the in-flight save effect always calls
    // the current handler, even if the prop changes mid-run.
    const onSuccessRef = useRef(onSuccess);
    onSuccessRef.current = onSuccess;

    // Reset + start save when the modal opens. Keep results + final phase
    // visible after close until the next open so the user can review.
    useEffect(() => {
        if (!open) {
            startedRef.current = false;
            return;
        }
        if (startedRef.current) return;
        startedRef.current = true;

        // Reset for a fresh run.
        setGroups([]);
        setLogs([]);
        setErrorPrompt(null);
        setPhase('running');
        setResults([]);
        setChosenActionId('');

        const pushLog = (text: string, kind: LogEntry['kind']) => {
            setLogs((prev) => [...prev, { id: ++logIdRef.current, text, kind }]);
        };

        save({
            onProgress: (event: SaveProgressEvent) => {
                if (event.phase === 'group-start') {
                    setGroups((prev) => [
                        ...prev,
                        { type: event.type, total: event.groupTotal, done: 0, status: 'in-progress' },
                    ]);
                } else if (event.phase === 'op-start') {
                    pushLog(`Saving ${GROUP_LABELS[event.type]} "${event.label}"…`, 'info');
                } else if (event.phase === 'op-done') {
                    pushLog('  → done', 'done');
                    setGroups((prev) => prev.map((g) =>
                        g.type === event.type ? { ...g, done: event.groupDone } : g,
                    ));
                } else if (event.phase === 'op-error') {
                    pushLog(`  ✕ ${event.error.message}`, 'error');
                    setGroups((prev) => prev.map((g) =>
                        g.type === event.type ? { ...g, status: 'error' } : g,
                    ));
                } else if (event.phase === 'group-done') {
                    setGroups((prev) => prev.map((g) =>
                        g.type === event.type
                            ? { ...g, done: event.groupDone, status: g.status === 'error' ? 'error' : 'done' }
                            : g,
                    ));
                } else if (event.phase === 'all-done') {
                    setResults(event.results);
                    setPhase('done');
                    onSuccessRef.current?.(event.results);
                } else if (event.phase === 'aborted') {
                    setResults(event.results);
                    setPhase('aborted');
                }
            },
            onError: (event) => new Promise<'ignore' | 'stop'>((resolve) => {
                setErrorPrompt({
                    message: `${GROUP_LABELS[event.type]} "${event.label}": ${event.error.message}`,
                    resolve: (decision) => {
                        setErrorPrompt(null);
                        resolve(decision);
                    },
                });
            }),
            onMigrationReview,
            entityName,
            entityBundle,
        }).catch(() => {
            // onError swallows ops with handlers; an exception here means save
            // hit something unrecoverable. Show as final aborted state.
            setPhase('aborted');
        });
    }, [open, save, onMigrationReview, entityName, entityBundle]);

    const availableActions = useMemo(
        () => actions.filter((a) => a.isAvailable(results)),
        [actions, results],
    );

    const progressGroups = useMemo<SaveProgressGroup[]>(() => SAVE_ORDER
        .map((type) => groups.find((g) => g.type === type))
        .filter((g): g is GroupState => !!g)
        .map((g) => ({ key: g.type, label: GROUP_LABELS[g.type], done: g.done, total: g.total, status: g.status })),
    [groups]);

    const handleDone = async () => {
        if (chosenActionId && chosenActionId !== '__none__') {
            const action = actions.find((a) => a.id === chosenActionId);
            if (action) {
                setActionRunning(true);
                try {
                    await action.run(results);
                } finally {
                    setActionRunning(false);
                }
            }
        }
        onClose();
    };

    const title = phase === 'done' ? t('Save Complete')
        : phase === 'aborted' ? t('Save Aborted')
        : t('Saving…');

    return (
        <Modal
            open={open}
            label={title}
            size="md"
            onClose={onClose}
            showApply={false}
            showClose={phase !== 'running'}
            canClose={() => phase !== 'running'}
        >
            {reviewNode}
            <div className={dialog.body}>
                <SaveProgressView phase={phase} groups={progressGroups} logs={logs} />

                {/* Post-save action picker. Sits BELOW the progress grid +
                    log stream so the user can review the trace and then
                    decide what to do next. */}
                {phase === 'done' && availableActions.length > 0 && (
                    <div className={dialog.block}>
                        <Text className={dialog.blockTitle} variant="subtitle2"><T>Next steps</T></Text>
                        <RadioGroup value={chosenActionId} onChange={(_, v) => setChosenActionId(v)}>
                            <FormControlLabel
                                value="__none__"
                                control={<Radio size="small" />}
                                label={<T>No action</T>}
                            />
                            {availableActions.map((a) => (
                                <FormControlLabel
                                    key={a.id}
                                    value={a.id}
                                    control={<Radio size="small" />}
                                    label={
                                        <span>
                                            <Text variant="body2">{a.label}</Text>
                                            {a.description && (
                                                <Text variant="caption" color="muted">
                                                    {a.description}
                                                </Text>
                                            )}
                                        </span>
                                    }
                                />
                            ))}
                        </RadioGroup>
                    </div>
                )}

                {/* Inline error prompt — only Ignore/Stop are actionable here */}
                {errorPrompt && (
                    <Alert
                        className={dialog.block}
                        severity="error"
                        action={<>
                            <Button size="small" onClick={() => errorPrompt.resolve('ignore')}>
                                <T>Ignore</T>
                            </Button>
                            <Button size="small" color="error" variant="contained" onClick={() => errorPrompt.resolve('stop')}>
                                <T>Stop</T>
                            </Button>
                        </>}
                    >
                        <AlertTitle><T>Save error</T></AlertTitle>
                        {errorPrompt.message}
                    </Alert>
                )}

                {(phase === 'done' || phase === 'aborted') && (
                    <div className={dialog.actions}>
                        {phase === 'done' && (
                            <Button onClick={handleDone} variant="contained" disabled={actionRunning}>
                                <T>Done</T>
                            </Button>
                        )}
                        {phase === 'aborted' && (
                            <Button onClick={onClose}><T>Close</T></Button>
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}
