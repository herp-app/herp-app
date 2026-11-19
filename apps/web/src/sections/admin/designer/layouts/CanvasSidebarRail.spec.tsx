import type { ILayoutRegion, ILayoutSidebarRail } from 'herp-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

/**
 * @file Spec that the sidebar rail on the designer canvas shows its texts translated: the caption,
 * the "off" tab, the empty hint, the footer and the labels of its sections.
 */

/** A test translator that marks every text it translated. */
const translate = (text: string) => `[${text}]`;
vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{translate(children)}</>,
    t: translate,
    useT: () => translate,
}));

const { HistoryProvider } = await import('../_shared/history/HistoryProvider');
const { LayoutDesignerProvider } = await import('./LayoutDesignerContext');
const { default: CanvasSidebarRail } = await import('./CanvasSidebarRail');

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [] };

function renderRail(sidebarRail: ILayoutSidebarRail): void {
    render(<HistoryProvider>
        <LayoutDesignerProvider root={ROOT} sidebarRail={sidebarRail} name="t" label="T" bundle="Bundle.t">
            <CanvasSidebarRail />
        </LayoutDesignerProvider>
    </HistoryProvider>);
}

afterEach(() => cleanup());

describe('<CanvasSidebarRail> texts', () => {
    it('translates the caption, the empty hint and the footer', () => {
        renderRail({ enabled: true, sections: [] });
        expect(screen.getByText('[Sidebar rail]')).toBeTruthy();
        expect(screen.getByText('[No sections yet]')).toBeTruthy();
        expect(screen.getByText('[Updated / created · always shown for a record]')).toBeTruthy();
    });

    it('translates the labels of its sections', () => {
        renderRail({ enabled: true, sections: [{ id: 'timeline', label: 'Activity', icon: 'history' }] });
        expect(screen.getByText('[Activity]')).toBeTruthy();
    });

    it('translates the tab of a rail that is switched off', () => {
        renderRail({ enabled: false, sections: [] });
        expect(screen.getByText('[Sidebar rail · off]')).toBeTruthy();
    });
});
