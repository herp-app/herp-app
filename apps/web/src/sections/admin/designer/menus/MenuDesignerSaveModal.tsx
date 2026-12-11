import { Alert, AlertTitle, Button } from "herp-ui";
import { useMemo } from 'react';
import T, { useT } from '../../../../components/translation/Translation';
import { Modal } from '../../../../app/modal/Modal';
import type { SaveState } from './useMenuDesignerSave';
import { SaveProgressView, type SaveProgressGroup } from '../_shared/save/SaveProgressView';
import dialog from '../_shared/save/SaveDialog.module.css';

/**
 * Save dialog for the MenuDesigner. Mirrors the visual structure of
 * `DesignerSaveModal` (used by Form / Display / Dashboard designers) but
 * reads from `useMenuDesignerSave`'s simpler group/log state instead of
 * the DesignerSave event stream. Two groups: Menus, Personas.
 *
 * @file Save dialog of the menu designer on the shared `SaveProgressView` and a kit Alert for the
 * errors of an aborted save (herp-ui, handover 10.10).
 */
export default function MenuDesignerSaveModal({
    open, saveState, onClose,
}: {
    open: boolean;
    saveState: SaveState;
    onClose: () => void;
}) {
    const t = useT();
    const { phase } = saveState;
    const groups = useMemo<SaveProgressGroup[]>(
        () => saveState.groups.map((g) => ({ key: g.name, label: g.label, done: g.done, total: g.total, status: g.status })),
        [saveState.groups],
    );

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
            <div className={dialog.body}>
                <SaveProgressView phase={phase} groups={groups} logs={saveState.log} />

                {phase === 'aborted' && saveState.errors.length > 0 && (
                    <Alert className={dialog.block} severity="error">
                        <AlertTitle><T>Some changes could not be saved</T></AlertTitle>
                        {saveState.errors.map((err, i) => (
                            <div key={i}>{err}</div>
                        ))}
                    </Alert>
                )}

                {(phase === 'done' || phase === 'aborted') && (
                    <div className={dialog.actions}>
                        {phase === 'done' && (
                            <Button onClick={onClose} variant="contained">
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
