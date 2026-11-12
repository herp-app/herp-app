import type { IElementBadgeVariant, IValues } from 'herp-types';
import { Box, Card, CardContent, Chip, styled } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { hasExpressions } from 'herp-expressions';
import { useMemo } from 'react';
import Icon from '../../ui/Icon';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';
import HtmlComment from '../../utils/HtmlComment';
import { useT } from '../translation/Translation';
import { contrastText, resolveColorToHex } from '../../utils/colorValue';

/**
 * @file Renders the `badge` slot element of a layout as a small chip with an optional colour and icon.
 */

const BadgeCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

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
