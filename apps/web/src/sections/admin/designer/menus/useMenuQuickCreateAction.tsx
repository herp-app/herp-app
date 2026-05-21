import { useCallback, useMemo, useRef, useState } from 'react';
import MenuQuickCreate from './MenuQuickCreate';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { useT } from '../../../../components/translation/Translation';

/**
 * Wires a `MenuQuickCreate` modal into a designer as a post-save
 * `SaveAction`. Returns the action to pass to `DesignerSaveModal` plus
 * the modal JSX to render alongside the designer.
 *
 * Usage:
 * ```tsx
 * const { saveAction, modal } = useMenuQuickCreateAction({
 *     linkHid: `Dashboard.${dashboard._hid}`,
 *     bundle: dashboard.bundle,
 *     suggestedLabel: dashboard.label,
 * });
 * return <>
 *     <DesignerSaveModal ... actions={[saveAction]} />
 *     {modal}
 * </>;
 * ```
 *
 * The SaveAction is shown after a successful save. Picking it opens the
 * MenuQuickCreate modal; the underlying SaveAction promise resolves once
 * the user closes the modal (either by creating an entry or cancelling).
 */
export interface UseMenuQuickCreateActionProps {
    /** Pre-bound link target, e.g. `Dashboard.<hid>`. */
    linkHid: string;
    /** Which action arm receives the link. Defaults to 'link'. */
    actionKind?: 'link' | 'edit' | 'display';
    /** Bundle the new menu belongs to. */
    bundle: string;
    /** Suggested label, typically the source resource's label. */
    suggestedLabel?: string;
    /** Suggested icon. */
    suggestedIcon?: string;
}

export default function useMenuQuickCreateAction({
    linkHid, actionKind, bundle, suggestedLabel, suggestedIcon,
}: UseMenuQuickCreateActionProps) {
    const t = useT();
    const [open, setOpen] = useState(false);
    // Holds the resolve callback of the SaveAction.run promise so we can
    // resume the save flow once the user closes the QuickCreate modal.
    const resolveRef = useRef<(() => void) | null>(null);

    const handleClose = useCallback(() => {
        setOpen(false);
        const resolve = resolveRef.current;
        resolveRef.current = null;
        resolve?.();
    }, []);

    const saveAction = useMemo<SaveAction>(() => ({
        id: 'menuQuickCreate',
        label: t('Create menu entry'),
        description: t('Adds a menu point that links to this resource.'),
        isAvailable: () => !!linkHid,
        run: () => new Promise<void>((resolve) => {
            resolveRef.current = resolve;
            setOpen(true);
        }),
    }), [linkHid, t]);

    const modal = (
        <MenuQuickCreate
            open={open}
            onClose={handleClose}
            linkHid={linkHid}
            actionKind={actionKind}
            bundle={bundle}
            suggestedLabel={suggestedLabel}
            suggestedIcon={suggestedIcon}
        />
    );

    return { saveAction, modal };
}
