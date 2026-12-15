import type { IMenu } from 'herp-types';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '../../../../test/util/test-utils';
import ListMenu from './ListMenu';

/**
 * @file Render specs of the left menu's group headings: a group (second level) shows its heading
 * only while it has an entry to show. A group without children, or whose children are all hidden
 * in the left sidebar (a feature that is switched off left it empty), shows nothing.
 */

vi.mock('../../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock('../useMenuItem', () => ({ default: () => ({ go: () => undefined, active: null }) }));
vi.mock('../../../app/tabs/useTabNavigate', () => ({ default: () => ({ openInNewTab: () => undefined, openInSplit: () => undefined }) }));
vi.mock('../../../utils/useConfiguration', () => ({ prefetchConfiguration: () => undefined }));

function menu(hid: string, label: string, parent?: string, extra: Partial<IMenu> = {}): IMenu {
    return { _hid: hid, type: 'menu', bundle: 'b', name: label.toLowerCase().replace(/\s/g, '-'), label, parent, action: { _hid: '' }, ...extra };
}

const ROOT = menu('Menu.6b0000000000000000000011', 'Main');
const FILLED = menu('Menu.6b0000000000000000000012', 'Filled group', ROOT._hid, { weight: 1 });
const ENTRY = menu('Menu.6b0000000000000000000013', 'An entry', FILLED._hid);
const EMPTY = menu('Menu.6b0000000000000000000014', 'Empty group', ROOT._hid, { weight: 2 });
const ONLY_HIDDEN = menu('Menu.6b0000000000000000000015', 'Hidden group', ROOT._hid, { weight: 3 });
const HIDDEN_ENTRY = menu('Menu.6b0000000000000000000016', 'A hidden entry', ONLY_HIDDEN._hid, { hiddenInLeftSidebar: true });

describe('ListMenu: group headings', () => {
    it('shows a group with an entry and leaves out groups without a visible entry', () => {
        render(<ListMenu menus={[ROOT, FILLED, ENTRY, EMPTY, ONLY_HIDDEN, HIDDEN_ENTRY]} hid={ROOT._hid} />);
        expect(screen.getByText('Filled group')).toBeTruthy();
        expect(screen.getByText('An entry')).toBeTruthy();
        expect(screen.queryByText('Empty group')).toBeNull();
        expect(screen.queryByText('Hidden group')).toBeNull();
        expect(screen.queryByText('A hidden entry')).toBeNull();
    });
});
