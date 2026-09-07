import type { IElementBadgeVariant, IValues } from 'herp-types';
import { Box, Card, CardContent, Chip, styled } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import * as Colors from '@mui/material/colors';
import { hasExpressions } from 'herp-expressions';
import { useMemo } from 'react';
import Icon from '../../ui/Icon';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';
import HtmlComment from '../../utils/HtmlComment';
import { useT } from '../translation/Translation';

const BadgeCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

const muiColors = Colors as { [key: string]: { [key: string | number]: string } };

/** Resolve a color value from the color-input widget (hex `#rrggbb` or a MUI
 *  palette preset key like `primary` / `red`) to a concrete hex. Returns
 *  undefined when unset so the chip keeps its default styling. */
function resolveColorToHex(
    color: string | undefined,
    palette: { primary: { main: string }; secondary: { main: string } },
): string | undefined {
    if (!color) return undefined;
    if (color.startsWith('#')) return color;
    switch (color) {
        case 'primary': return palette.primary.main;
        case 'secondary': return palette.secondary.main;
        default: return muiColors[color]?.[500];
    }
}

/** Pick black or white text for readability against a hex background. */
function contrastText(hex: string): string {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return '#fff';
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    // Perceived luminance (sRGB) — dark text on light backgrounds, else white.
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? 'rgba(0,0,0,0.87)' : '#fff';
}

/**
 * Renderer for `slot.element = { badge: { text, color?, icon?, wrapper? } }`.
 * A compact MUI `Chip`: author-chosen `color` + optional `icon`, the `text`
 * resolved through the data-context (so `{{context(...)}}` works, same path as
 * LayoutText). `color` is a fixed enum — *when* the badge appears is a layout
 * condition, not badge logic.
 *
 * `wrapper`: `card` → MUI Card, `plain` → inline Box, `none` → no wrapper.
 */
export default function LayoutBadge({ badge }: { badge: IElementBadgeVariant }) {
    const theme = useTheme();
    const t = useT();
    const wrapper = badge.wrapper ?? 'plain';
    const rawText = badge.text ?? '';

    // Resolve expression templates; skip the work (and the fresh-ref churn) for
    // static text — mirrors LayoutText.
    const resolveInput = useMemo<IValues | undefined>(
        () => (hasExpressions(rawText) ? ({ _hid: '__LayoutBadge__', text: rawText } as IValues) : undefined),
        [rawText],
    );
    const { resolved } = useDataContextResolver<IValues & { text?: string }>(resolveInput);
    const text = (typeof resolved?.text === 'string' ? resolved.text : undefined) ?? rawText;

    // Freely chosen color (hex or preset) → concrete hex applied via sx, since
    // MUI Chip's `color` prop only accepts named theme roles. Unset → default chip.
    const hex = resolveColorToHex(badge.color, theme.palette);
    const chip = (
        <Chip
            // Static text is a UI string; a resolved expression is data (e.g. an SKU)
            // and must not be reported as untranslated.
            label={resolveInput ? text : t(text)}
            size="small"
            icon={badge.icon ? <Icon>{badge.icon}</Icon> : undefined}
            sx={hex ? {
                bgcolor: hex,
                color: contrastText(hex),
                '& .MuiChip-icon': { color: 'inherit' },
            } : undefined}
        />
    );
    const marker = <HtmlComment text="ELEMENT: LayoutBadge" />;

    if (wrapper === 'card') {
        return <BadgeCard>{marker}<CardContent>{chip}</CardContent></BadgeCard>;
    }
    if (wrapper === 'none') {
        return <>{marker}{chip}</>;
    }
    return <Box sx={{ width: '100%' }}>{marker}{chip}</Box>;
}
