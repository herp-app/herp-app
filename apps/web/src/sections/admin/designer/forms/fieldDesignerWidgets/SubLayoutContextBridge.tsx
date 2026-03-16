import type { ILayoutDesigner2ContextState, LayoutDesigner2Action } from '../../layouts2/LayoutDesigner2Context';
import { useCallback, useMemo } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { Layout2StateContext, Layout2DispatchContext } from '../../layouts2/LayoutDesigner2Context';
import { CanvasIdPrefixContext } from '../../layouts2/LayoutDesigner2Canvas';
import { useFormDesigner2State, useFormDesigner2Dispatch } from '../FormDesigner2Context';

type Props = {
    fieldHid: string;
    children: React.ReactNode;
};

/**
 * Bridges form designer state into Layout2 contexts for a sub-layout.
 * Wraps LayoutDesigner2Canvas so it reads from the sub-layout's root
 * and dispatches through SUB_LAYOUT_UPDATE.
 */
export default function SubLayoutContextBridge({ fieldHid, children }: Props) {
    const { subLayouts, activeSubLayout, selectedPath, advancedMode } = useFormDesigner2State();
    const formDispatch = useFormDesigner2Dispatch();

    const subLayout = subLayouts[fieldHid];

    const layout2State: ILayoutDesigner2ContextState = useMemo(() => ({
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

    const wrappedDispatch = useCallback((action: LayoutDesigner2Action) => {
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
            <Layout2StateContext.Provider value={layout2State}>
                <Layout2DispatchContext.Provider value={wrappedDispatch}>
                    {children}
                </Layout2DispatchContext.Provider>
            </Layout2StateContext.Provider>
        </CanvasIdPrefixContext.Provider>
    );
}
