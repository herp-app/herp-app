import type { IFormFieldState, IFormState, IUser } from 'herp-types';
import type { FormCloseRef } from './FormWindowCloseHandler';
import type { IFormMeta } from '../formContext/atoms';
import { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider, createStore } from 'jotai';
import { FormValidationModes } from 'herp-types';
import FormWindowCloseHandler from './FormWindowCloseHandler';
import { TabIdProvider, runWillNavigateHooks } from '../../../app/tabs/TabContext';
import { UnsavedChangesProvider } from '../../../app/unsaved/UnsavedChanges';
import { InlineRecordContext } from '../../../app/modal/inlineRecordContext';
import { FormInstanceContext, fieldKey, fieldPathsAtom, fieldStateAtomFamily, formMetaAtom, presenceAtom } from '../formContext/atoms';

/**
 * @file Render specs of the form close guard: an armed guard with unsaved changes asks before
 * closing when the user is alone — also without any collaboration session (empty presence), the
 * case it used to miss — and when the user's own second connection is present; another person in
 * the session, no changes, or a guard that is not armed close at once. "Yes" closes the dialog and
 * then closes, "No" stays. Inside a tab the guard asks through the tab's "Save changes?" question
 * instead: for leaving the tab and for its own close, which "Don't save" lets through.
 */

vi.mock('../../translation/Translation', () => {
    const t = (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input);
    return { default: ({ children }: { children: string }) => <>{children}</>, t, useT: () => t };
});

const FORM_ID = 'close-form';

const me = { _hid: 'User.6a1f00000000000000000001', realName: 'Me', username: 'me' } as IUser;
const other = { _hid: 'User.6a1f00000000000000000002', realName: 'Other', username: 'other' } as IUser;
const machine = { _hid: 'User.6a1f00000000000000000003', realName: 'Bot', username: 'bot', userType: ['machine'] } as IUser;

const present = (user: IUser): IFormState['presence'][number] => ({ user });

function fieldState(dirty: boolean): IFormFieldState {
    return {
        _hid: 'Field__string.6a1f00000000000000000010',
        initialValue: 'a',
        value: dirty ? 'b' : 'a',
        touched: dirty,
        changed: dirty,
        error: null,
        errorShow: false,
        edits: [],
        focus: [],
        path: [],
        schemaPath: [],
        excluded: false,
    };
}

function renderGuard({ armed = true, dirty = true, presence = [] as IFormState['presence'], inTab = false, inline = undefined as string | undefined } = {}) {
    const store = createStore();
    const meta = {
        _hid: 'Form.6a1f00000000000000000011',
        name: 'f',
        schema: {},
        schemaComplete: {},
        user: me,
        initialValues: { _hid: '' },
        formConfiguration: { mode: FormValidationModes.edit },
        debug: false,
    } as IFormMeta;
    store.set(formMetaAtom, { [FORM_ID]: meta });
    store.set(fieldPathsAtom, { [FORM_ID]: ['title'] });
    store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'title')), fieldState(dirty));
    store.set(presenceAtom, { [FORM_ID]: presence });
    const ref = createRef<FormCloseRef>();
    render(
        <Provider store={store}>
            <FormInstanceContext.Provider value={FORM_ID}>
                {inTab
                    ? <TabIdProvider tabId="tab-1"><UnsavedChangesProvider>
                        {inline
                            ? <InlineRecordContext.Provider value={{ label: inline }}><FormWindowCloseHandler ref={ref} armed={armed} /></InlineRecordContext.Provider>
                            : <FormWindowCloseHandler ref={ref} armed={armed} />}
                    </UnsavedChangesProvider></TabIdProvider>
                    : <FormWindowCloseHandler ref={ref} armed={armed} />}
            </FormInstanceContext.Provider>
        </Provider>,
    );
    const close = vi.fn();
    act(() => ref.current?.onClose(close));
    return { close };
}

const dialogShown = () => screen.queryByText('Unsaved changes') !== null;

describe('FormWindowCloseHandler', () => {
    it('asks with unsaved changes and no collaboration session', () => {
        const { close } = renderGuard({ presence: [] });
        expect(dialogShown()).toBe(true);
        expect(close).not.toHaveBeenCalled();
    });

    it('asks when only the user is present', () => {
        const { close } = renderGuard({ presence: [present(me)] });
        expect(dialogShown()).toBe(true);
        expect(close).not.toHaveBeenCalled();
    });

    it('asks when the user is present twice (a second connection)', () => {
        const { close } = renderGuard({ presence: [present(me), present(me)] });
        expect(dialogShown()).toBe(true);
        expect(close).not.toHaveBeenCalled();
    });

    it('asks when the only other participant is a machine user', () => {
        const { close } = renderGuard({ presence: [present(me), present(machine)] });
        expect(dialogShown()).toBe(true);
        expect(close).not.toHaveBeenCalled();
    });

    it('closes at once while another person is present', () => {
        const { close } = renderGuard({ presence: [present(me), present(other)] });
        expect(dialogShown()).toBe(false);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('closes at once without unsaved changes', () => {
        const { close } = renderGuard({ dirty: false });
        expect(dialogShown()).toBe(false);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('closes at once when not armed', () => {
        const { close } = renderGuard({ armed: false });
        expect(dialogShown()).toBe(false);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('"Yes" closes the dialog, then closes', async () => {
        const { close } = renderGuard();
        fireEvent.click(screen.getByText('Yes'));
        expect(close).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(dialogShown()).toBe(false));
    });

    it('"No" stays and forgets the pending close', async () => {
        const { close } = renderGuard();
        fireEvent.click(screen.getByText('No'));
        await waitFor(() => expect(dialogShown()).toBe(false));
        expect(close).not.toHaveBeenCalled();
    });
});

describe('FormWindowCloseHandler in a tab', () => {
    it('asks through the tab\'s question, and "Don\'t save" closes', async () => {
        const { close } = renderGuard({ inTab: true });
        await waitFor(() => expect(screen.getByText('Save changes?')).toBeTruthy());
        expect(dialogShown()).toBe(false);
        expect(close).not.toHaveBeenCalled();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: "Don't save" })); });
        await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    });

    it('lets the tab\'s question ask when the tab is left, Cancel stays', async () => {
        renderGuard({ inTab: true });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
        const next = vi.fn();
        await act(async () => { runWillNavigateHooks('tab-1', next); });
        expect(screen.getByText('Save changes?')).toBeTruthy();
        expect(dialogShown()).toBe(false);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
        expect(next).not.toHaveBeenCalled();
    });

    it('names a form open below its field by its record ("New Address")', async () => {
        renderGuard({ inTab: true, inline: 'Address' });
        await waitFor(() => expect(screen.getByText('Save changes?')).toBeTruthy());
        expect(screen.getByRole('alertdialog').textContent).toContain('New Address');
        expect(screen.getByRole('alertdialog').textContent).toContain('Not created yet');
    });
});
