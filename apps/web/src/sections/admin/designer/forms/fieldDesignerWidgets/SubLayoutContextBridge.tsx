import type { ILayoutDesignerContextState, LayoutDesignerAction } from '../../layouts/LayoutDesignerContext';
import { useCallback, useMemo } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { LayoutStateContext, LayoutDispatchContext } from '../../layouts/LayoutDesignerContext';
import { CanvasIdPrefixContext } from '../../layouts/LayoutDesignerCanvas';
import { useFormDesignerState, useFormDesignerDispatch } from '../FormDesignerContext';

type Props = {
    fieldHid: string;
    children: React.ReactNode;
};

/**
 * Bridges form designer state into Layout contexts for a sub-layout.
 * Wraps LayoutDesignerCanvas so it reads from the sub-layout's root
 * and dispatches through SUB_LAYOUT_UPDATE.
 */
export default function SubLayoutContextBridge({ fieldHid, children }: Props) {
    const { subLayouts, activeSubLayout, selectedPath, advancedMode } = useFormDesignerState();
    const formDispatch = useFormDesignerDispatch();

    const subLayout = subLayouts[fieldHid];

    const layoutState: ILayoutDesignerContextState = useMemo(() => ({
        root: (subLayout?.root && getUntrackedObject(subLayout.root)) ?? subLayout?.root ?? { id: 'root', layout: 'stack', elements: [] },
        name: subLayout?.meta.name ?? '',
        label: subLayout?.meta.label ?? '',
        bundle: '',
        _hid: subLayout?.meta._hid,
        // Only expose selectedPath when THIS sub-layout is active
        selectedPath: activeSubLayout === fieldHid ? selectedPath : undefined,
        advancedMode,
        canUndo: false,
        canRedo: false,
    }), [subLayout, activeSubLayout, fieldHid, selectedPath, advancedMode]);

    const wrappedDispatch = useCallback((action: LayoutDesignerAction) => {
        switch (action.type) {
            case 'SELECT':
                formDispatch({ type: 'SUB_LAYOUT_SELECT', fieldHid, path: action.path });
                break;
            case 'DESELECT':
                formDispatch({ type: 'SUB_LAYOUT_DESELECT' });
                break;
            case 'TOGGLE_ADVANCED':
                formDispatch(action);
                break;
            default:
                formDispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid, action });
                break;
        }
    }, [formDispatch, fieldHid]);

    const prefix = `sub:${fieldHid}:`;

    return (
        <CanvasIdPrefixContext.Provider value={prefix}>
            <LayoutStateContext.Provider value={layoutState}>
                <LayoutDispatchContext.Provider value={wrappedDispatch}>
                    {children}
                </LayoutDispatchContext.Provider>
            </LayoutStateContext.Provider>
        </CanvasIdPrefixContext.Provider>
    );
}
