import type { ReactNode } from 'react';
import { describe, it, expect } from 'vitest';
import { Provider, createStore, useAtomValue, useSetAtom } from 'jotai';
import { act, render, screen, waitFor } from '../../../test/util/test-utils';
import {
    FormLayoutFormInfoProvider,
    addPathAtom,
    layoutFormInfoAtom,
    useForwardToParent,
} from './LayoutFormInfoContext';
import LayoutEmptyFieldReporter from './LayoutEmptyFieldReporter';

/**
 * @file Specs of the scoped per-container channel: an empty-field reporter marks its path in its
 * container (`SET_EMPTY`) and clears it on unmount, the mark reaches the parent container through
 * `useForwardToParent` from the first commit on, `ADD_PATH` is still forwarded (deferred), and adding
 * a child path keeps the empty-field list.
 */

/** Prints a container scope's child paths and empty paths. */
function Probe({ id }: { id: string }) {
    const info = useAtomValue(layoutFormInfoAtom);
    return <span data-testid={id}>{`${info.childrenFieldPath.join(',')}|${info.emptyFieldPath.join(',')}`}</span>;
}

/** A nested container: own scope, forwarding to the scope it is rendered in. */
function Container({ children }: { children: ReactNode }) {
    const forwardToParent = useForwardToParent();
    return <FormLayoutFormInfoProvider onDispatch={forwardToParent}>{children}</FormLayoutFormInfoProvider>;
}

/** Adds a child path on click (like a Field registering itself). */
function AddPathButton({ pathId }: { pathId: string }) {
    const addPath = useSetAtom(addPathAtom);
    return <button type="button" onClick={() => addPath(pathId)}>add</button>;
}

function renderTree(inner: ReactNode) {
    return render(
        <Provider store={createStore()}>
            <FormLayoutFormInfoProvider>
                <Probe id="outer" />
                <Container>
                    <Probe id="inner" />
                    {inner}
                </Container>
            </FormLayoutFormInfoProvider>
        </Provider>,
    );
}

const text = (id: string) => screen.getByTestId(id).textContent;

describe('LayoutFormInfoContext: SET_EMPTY', () => {
    it('marks an empty field in its container and clears the mark on unmount', () => {
        const store = createStore();
        const tree = (reporter: boolean) => (
            <Provider store={store}>
                <FormLayoutFormInfoProvider>
                    <Container>
                        <Probe id="inner" />
                        {reporter && <LayoutEmptyFieldReporter pathId="price" />}
                    </Container>
                </FormLayoutFormInfoProvider>
            </Provider>
        );
        const view = render(tree(true));
        expect(text('inner')).toBe('|price');
        view.rerender(tree(false));
        expect(text('inner')).toBe('|');
    });

    it('forwards the mark to the parent container from the first commit on', () => {
        renderTree(<><LayoutEmptyFieldReporter pathId="price" /><LayoutEmptyFieldReporter pathId="notes" /></>);
        expect(text('outer')).toBe('|price,notes');
    });

    it('forwards clearing the mark to the parent container', () => {
        function Toggle() {
            return <Container><LayoutEmptyFieldReporter pathId="price" /></Container>;
        }
        const store = createStore();
        const view = render(
            <Provider store={store}>
                <FormLayoutFormInfoProvider>
                    <Probe id="outer" />
                    <Toggle />
                </FormLayoutFormInfoProvider>
            </Provider>,
        );
        expect(text('outer')).toBe('|price');
        view.rerender(
            <Provider store={store}>
                <FormLayoutFormInfoProvider>
                    <Probe id="outer" />
                </FormLayoutFormInfoProvider>
            </Provider>,
        );
        expect(text('outer')).toBe('|');
    });
});

describe('LayoutFormInfoContext: ADD_PATH', () => {
    it('keeps the empty-field list when a child path is added', () => {
        renderTree(<><LayoutEmptyFieldReporter pathId="price" /><AddPathButton pathId="title" /></>);
        act(() => { screen.getByText('add').click(); });
        expect(text('inner')).toBe('title|price');
    });

    it('still forwards a child path to the parent container (deferred)', async () => {
        renderTree(<AddPathButton pathId="title" />);
        act(() => { screen.getByText('add').click(); });
        await waitFor(() => expect(text('outer')).toBe('title|'));
    });
});
