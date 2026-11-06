import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';

import { HistoryProvider, useHistory, useHistoryFlags } from './HistoryProvider';

/**
 * @file Basic tests of the designer history coordinator: undo order across
 * modules, merging of pushes and redo. Only three for now, extend later.
 */

interface ApiHandles {
    api: ReturnType<typeof useHistory>;
    flags: ReturnType<typeof useHistoryFlags>;
}

function ApiBridge({ apiRef }: { apiRef: { current: ApiHandles | null } }) {
    const api = useHistory();
    const flags = useHistoryFlags();
    useEffect(() => {
        apiRef.current = { api, flags };
    });
    return null;
}

function setup(register: { layout?: (s: unknown) => void; placer?: (s: unknown) => void } = {}) {
    const apiRef: { current: ApiHandles | null } = { current: null };

    function Setup() {
        const api = useHistory();
        useEffect(() => {
            const cleanups: Array<() => void> = [];
            if (register.layout) cleanups.push(api.registerSetter('layout', register.layout));
            if (register.placer) cleanups.push(api.registerSetter('placer', register.placer));
            return () => cleanups.forEach((c) => c());
        }, [api]);
        return null;
    }

    render(
        <HistoryProvider>
            <ApiBridge apiRef={apiRef} />
            <Setup />
        </HistoryProvider>,
    );
    const get = () => {
        if (!apiRef.current) throw new Error('not mounted');
        return apiRef.current;
    };
    return {
        push: (args: Parameters<ReturnType<typeof useHistory>['push']>[0]) => act(() => get().api.push(args)),
        undo: () => act(() => get().api.undo()),
        redo: () => act(() => get().api.redo()),
        flags: () => get().flags,
    };
}

describe('HistoryProvider', () => {
    it('preserves chronological ordering across modules', () => {
        const layoutSetter = vi.fn();
        const placerSetter = vi.fn();
        const t = setup({ layout: layoutSetter, placer: placerSetter });

        // Layout-A → Placer-B → Layout-C
        t.push({ moduleId: 'layout', prevState: 'L0', nextState: 'L1' });
        t.push({ moduleId: 'placer', prevState: 'P0', nextState: 'P1' });
        t.push({ moduleId: 'layout', prevState: 'L1', nextState: 'L2' });

        // Undo three times — must reverse C, B, A in that order.
        t.undo(); t.undo(); t.undo();

        expect(layoutSetter).toHaveBeenNthCalledWith(1, 'L1');     // undo C
        expect(placerSetter).toHaveBeenNthCalledWith(1, 'P0');     // undo B
        expect(layoutSetter).toHaveBeenNthCalledWith(2, 'L0');     // undo A
    });

    it('coalesces same-module + same mergeKey within debounce window', () => {
        const setter = vi.fn();
        const t = setup({ layout: setter });

        t.push({ moduleId: 'layout', prevState: 'A', nextState: 'B', mergeKey: 'rename:f1' });
        t.push({ moduleId: 'layout', prevState: 'B', nextState: 'C', mergeKey: 'rename:f1' });
        t.push({ moduleId: 'layout', prevState: 'C', nextState: 'D', mergeKey: 'rename:f1' });

        expect(t.flags().pastDepth).toBe(1);

        t.undo();
        // One undo restores the original prevState ('A'), not intermediate steps.
        expect(setter).toHaveBeenCalledWith('A');
    });

    it('redo restores nextState; new push after undo clears the future stack', () => {
        const setter = vi.fn();
        const t = setup({ layout: setter });

        t.push({ moduleId: 'layout', prevState: 'A', nextState: 'B' });
        t.undo();
        expect(t.flags().canRedo).toBe(true);

        t.redo();
        expect(setter).toHaveBeenLastCalledWith('B');

        t.undo();
        t.push({ moduleId: 'layout', prevState: 'A', nextState: 'X' });
        expect(t.flags().canRedo).toBe(false);
    });
});
