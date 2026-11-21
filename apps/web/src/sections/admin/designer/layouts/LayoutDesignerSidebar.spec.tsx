import type { ILayoutRegion, ISchema } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

/**
 * @file Spec of the layout settings shown when nothing is selected: they include the sidebar rail's
 * settings, but not for a layout whose canvas has no rail (the embedded layout of a document
 * widget, which never draws one at run time).
 */

vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
vi.mock('../../../../components/forms/Form', () => ({ default: () => null }));
vi.mock('./SidebarRailSettings', () => ({ default: () => <span data-testid="rail-settings" /> }));

const { HistoryProvider } = await import('../_shared/history/HistoryProvider');
const { LayoutDesignerProvider } = await import('./LayoutDesignerContext');
const { default: LayoutDesignerSidebar } = await import('./LayoutDesignerSidebar');

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [] };
const LAYOUT_SCHEMA = { label: { type: 'field', fieldType: 'string', name: 'label', label: 'Label', bundle: 'b' } } as unknown as ISchema;

function renderSidebar(sidebarRail?: boolean) {
    return render(<HistoryProvider>
        <LayoutDesignerProvider root={ROOT} name="t" label="T" bundle="Bundle.t" layoutSchema={LAYOUT_SCHEMA}>
            {sidebarRail === undefined ? <LayoutDesignerSidebar /> : <LayoutDesignerSidebar sidebarRail={sidebarRail} />}
        </LayoutDesignerProvider>
    </HistoryProvider>);
}

afterEach(() => cleanup());

describe('<LayoutDesignerSidebar> layout settings', () => {
    it('show the sidebar rail settings by default', () => {
        renderSidebar();
        expect(screen.getByTestId('rail-settings')).toBeTruthy();
    });

    it('leave the sidebar rail settings out for a layout without a rail', () => {
        renderSidebar(false);
        expect(screen.queryByTestId('rail-settings')).toBeNull();
    });
});
