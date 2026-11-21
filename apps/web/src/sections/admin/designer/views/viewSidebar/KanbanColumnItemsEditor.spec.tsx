import type { IField, IView } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

/**
 * @file Spec of the kanban column editor: a column keeps its item document (colour, icon) when
 * its label changes and when its key follows the new label.
 */

vi.mock('../../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
const setField = vi.hoisted(() => vi.fn());
vi.mock('../../_shared/field/FieldResolver', () => ({ useFieldResolver: () => ({ setField }) }));

const { KanbanColumnItemsEditor } = await import('./KanbanColumnItemsEditor');

const COLUMNS = {
    _hid: 'Field__enumeration.6526b7e0f1c2a3b4c5d6e780', type: 'field', fieldType: 'enumeration', bundle: 'b',
    name: 'status', label: 'Status',
    items: { todo: { label: 'To do', color: 'red', icon: 'flag' }, done: { label: 'Done' } },
} as unknown as IField;

/** The editor on a view whose type follows its changes, as the view designer does. */
function Host({ changes }: { changes: Array<IView['viewType']> }) {
    const [view, setView] = useState({ viewType: { kanban: { columns: COLUMNS } }, entity: { fields: {} } } as unknown as IView);
    return <KanbanColumnItemsEditor view={view} onViewTypeChange={(next) => {
        changes.push(next);
        setView((current) => ({ ...current, viewType: next }));
    }} />;
}

afterEach(() => cleanup());

describe('<KanbanColumnItemsEditor>', () => {
    it('keeps colour and icon of a column when its label and then its key change', () => {
        const changes: Array<IView['viewType']> = [];
        render(<Host changes={changes} />);

        fireEvent.change(screen.getByDisplayValue('To do'), { target: { value: 'Open' } });
        fireEvent.blur(screen.getByDisplayValue('Open'));

        const items = (changes.at(-1)?.kanban?.columns as unknown as { items: Record<string, unknown> }).items;
        expect(Object.keys(items)).toEqual(['open', 'done']);
        expect(items.open).toEqual({ label: 'Open', color: 'red', icon: 'flag' });
    });
});
