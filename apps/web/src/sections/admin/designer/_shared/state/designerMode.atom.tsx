import { atom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect } from 'react';

export type DesignerMode = 'input' | 'display' | 'all';

/**
 * Global designer-mode atom. Set once by the top-level designer
 * (FormDesigner = `'input'`, DisplayDesigner = `'display'`). The third value
 * `'all'` exposes both input + display choosers side-by-side for editors that
 * want to author both at once.
 *
 * Singleton-scope (S). Only one designer is alive in the page at a time, so a
 * single shared atom is sufficient — switching designers replaces the value.
 * If nested designers ever need independent values, lift this to a P-pattern
 * (keyed atoms + React.createContext) without changing consumers.
 */
export const designerModeAtom = atom<DesignerMode>('input');

/** Read-only access to the current designer mode. */
export function useDesignerMode(): DesignerMode {
    return useAtomValue(designerModeAtom);
}

/**
 * Mount-only setter. The top-level designer renders this once with its mode;
 * the atom mirrors the mode as long as the designer is mounted. Children read
 * via `useDesignerMode()` — no prop drilling.
 */
export function DesignerModeBoundary({ mode, children }: {
    mode: DesignerMode;
    children: React.ReactNode;
}) {
    const setMode = useSetAtom(designerModeAtom);
    useEffect(() => {
        setMode(mode);
    }, [mode, setMode]);
    return <>{children}</>;
}

// Convenience predicates so consumers don't have to spell out '|' checks.
export function showsInputChooser(mode: DesignerMode): boolean {
    return mode === 'input' || mode === 'all';
}
export function showsDisplayChooser(mode: DesignerMode): boolean {
    return mode === 'display' || mode === 'all';
}
