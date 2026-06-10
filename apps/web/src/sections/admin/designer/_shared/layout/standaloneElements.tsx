import type { ILayoutSlotElement } from 'herp-types';
import type { SvgIconComponent } from '@mui/icons-material';
import { Stack, Typography } from '@mui/material';
import TextFieldsIcon from '@mui/icons-material/TextFields';
import VisibilityIcon from '@mui/icons-material/Visibility';
import TableChartIcon from '@mui/icons-material/TableChart';
import TimelineIcon from '@mui/icons-material/Timeline';
import { LayoutElementDraggable } from '../field/FieldDraggables';
import { TextElementSettings } from './TextElementSettings';
import { DisplayElementSettings } from './DisplayElementSettings';
import { ViewElementSettings } from './ViewElementSettings';
import { TimelineElementSettings } from './TimelineElementSettings';

/**
 * Single source of truth for the "standalone" slot-element variants — the ones a
 * user drags from a palette into a slot WITHOUT a pre-bound target hid
 * (text / display / view / timeline; `field` and `embeddedLayout` always carry a
 * target and use their own paths). Every designer (form / display / dashboard)
 * reads this registry, so adding an element is one entry here plus its herp-types
 * variant arm and its runtime renderer (Layout.tsx). No more 3× wiring.
 */
export type StandaloneKind = 'text' | 'display' | 'view' | 'timeline';

interface StandaloneElementDef {
    kind: StandaloneKind;
    label: string;
    description: string;
    Icon: SvgIconComponent;
    /** The empty element block dropped before first configuration. */
    empty(): ILayoutSlotElement;
    /** The right-sidebar settings panel for this variant. Returns null when the
     *  element's variant payload is absent (kind mismatch). */
    renderSettings(
        element: ILayoutSlotElement,
        update: (next: ILayoutSlotElement) => void,
    ): React.ReactNode | null;
}

export const STANDALONE_ELEMENTS: StandaloneElementDef[] = [
    {
        kind: 'text',
        label: 'Text',
        description: 'Inline markdown block',
        Icon: TextFieldsIcon,
        empty: () => ({ text: { body: '' } }),
        renderSettings: (el, update) =>
            el.text ? <TextElementSettings value={el.text} onChange={(next) => update({ text: next })} /> : null,
    },
    {
        kind: 'display',
        label: 'Display',
        description: 'Embedded display of a content record',
        Icon: VisibilityIcon,
        empty: () => ({ display: { displayReference: '', contentId: '' } }),
        renderSettings: (el, update) =>
            el.display ? <DisplayElementSettings value={el.display} onChange={(next) => update({ display: next })} /> : null,
    },
    {
        kind: 'view',
        label: 'View',
        description: 'Embedded list / table / kanban',
        Icon: TableChartIcon,
        empty: () => ({ view: { viewReference: '' } }),
        renderSettings: (el, update) =>
            el.view ? <ViewElementSettings value={el.view} onChange={(next) => update({ view: next })} /> : null,
    },
    {
        kind: 'timeline',
        label: 'Timeline',
        description: 'Activity feed (versions, comments, plug-ins)',
        Icon: TimelineIcon,
        empty: () => ({ timeline: { timelineReference: '' } }),
        renderSettings: (el, update) =>
            el.timeline ? <TimelineElementSettings value={el.timeline} onChange={(next) => update({ timeline: next })} /> : null,
    },
];

/** True for a standalone element kind (used by the designer drop handlers, where
 *  the drag payload field is loosely typed). */
export function isStandaloneKind(kind?: unknown): kind is StandaloneKind {
    return typeof kind === 'string' && STANDALONE_ELEMENTS.some((e) => e.kind === kind);
}

/** Build the empty element block for a standalone kind. */
export function emptyStandaloneElement(kind: StandaloneKind): ILayoutSlotElement {
    const def = STANDALONE_ELEMENTS.find((e) => e.kind === kind);
    if (!def) throw new Error(`Unknown standalone element kind: ${kind}`);
    return def.empty();
}

/** Right-sidebar settings for a placed element, or null if not a standalone kind. */
export function renderStandaloneSettings(
    element: ILayoutSlotElement,
    update: (next: ILayoutSlotElement) => void,
): React.ReactNode | null {
    for (const def of STANDALONE_ELEMENTS) {
        const node = def.renderSettings(element, update);
        if (node) return node;
    }
    return null;
}

/** The palette section listing every standalone element as a draggable. Shared
 *  by the form / display / dashboard element palettes. */
export function StandaloneElementPalette() {
    return (
        <Stack spacing={0}>
            <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                Layout Elements
            </Typography>
            {STANDALONE_ELEMENTS.map((e) => (
                <LayoutElementDraggable key={e.kind} kind={e.kind} label={e.label} description={e.description} Icon={e.Icon} />
            ))}
        </Stack>
    );
}
