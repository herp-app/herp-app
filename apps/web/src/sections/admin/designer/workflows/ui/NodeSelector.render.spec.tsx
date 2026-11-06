import type { IListResponse } from 'herp-types';
import type { INodeTypeDescriptor } from '../workflowTypes';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '../../../../../../test/util/test-utils';
import NodeSelector, { paletteEntries } from './NodeSelector';

/**
 * @file Render spec of the workflow node palette's sub-groups: node types with a `subGroup` sit
 * under a closed, collapsible heading inside their group (where the first of them is), the
 * heading opens on click, and a search shows matching sub-group members without opening it.
 */

vi.mock('../../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

function descriptor(id: string, label: string, subGroup?: string): INodeTypeDescriptor {
    return {
        id, label, group: 'data', branches: ['default'], trigger: false, freeformInputs: false,
        compensable: false, container: false, ...(subGroup ? { subGroup } : {}),
    };
}

const DESCRIPTORS: INodeTypeDescriptor[] = [
    descriptor('workflow/data/fetch', 'Fetch content'),
    descriptor('workflow/list/new', 'New list', 'Lists'),
    descriptor('workflow/list/append', 'Add to list', 'Lists'),
    descriptor('workflow/data/update', 'Update content'),
];

vi.mock('../../../../../utils/useConfiguration', () => ({
    default: () => ({ data: { data: DESCRIPTORS, length: DESCRIPTORS.length } as IListResponse<INodeTypeDescriptor> }),
}));

vi.mock('../WorkflowDesignerContext', () => ({
    useWorkflowDesignerActions: () => ({ addNode: () => {} }),
}));

describe('NodeSelector sub-groups', () => {
    it('places a sub-group where its first node type is', () => {
        expect(paletteEntries(DESCRIPTORS).map((entry) => entry.kind === 'node' ? entry.descriptor.id : `${entry.name}: ${entry.descriptors.length}`))
            .toEqual(['workflow/data/fetch', 'Lists: 2', 'workflow/data/update']);
    });

    it('starts closed and opens on click', () => {
        const onSelect = vi.fn<(picked: INodeTypeDescriptor) => void>();
        render(<NodeSelector onSelect={onSelect} />);

        expect(screen.getByText('Fetch content')).toBeTruthy();
        expect(screen.queryByText('New list')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'Lists' }));
        fireEvent.click(screen.getByText('Add to list'));
        expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'workflow/list/append' }));
    });

    it('shows matching sub-group members while searching', () => {
        render(<NodeSelector onSelect={() => {}} />);

        fireEvent.change(screen.getByPlaceholderText('Search'), { target: { value: 'new' } });
        expect(screen.getByText('New list')).toBeTruthy();
        expect(screen.queryByText('Add to list')).toBeNull();
        expect(screen.queryByText('Fetch content')).toBeNull();
    });
});
