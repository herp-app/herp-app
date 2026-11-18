import { useEffect } from 'react';
import { useSetAtom } from 'jotai';
import { setPathEmptyAtom } from './LayoutFormInfoContext';

/**
 * @file Stand-in for a field placement the layout hid because the field is empty: renders nothing,
 * but marks the field's path as empty in its layout container while mounted, so the container's
 * header (and every enclosing one) can show "+N empty".
 */

export default function LayoutEmptyFieldReporter({ pathId }: { pathId: string }) {
    const setPathEmpty = useSetAtom(setPathEmptyAtom);
    useEffect(() => {
        setPathEmpty({ pathId, empty: true });
        return () => setPathEmpty({ pathId, empty: false });
    }, [pathId, setPathEmpty]);
    return null;
}
