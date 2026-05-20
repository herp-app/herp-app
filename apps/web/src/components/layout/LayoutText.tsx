import type { IElementTextVariant } from 'herp-types';
import { Box, Card, CardContent, styled } from '@mui/material';
import { MarkdownRenderer } from '../fields/displayWidgets/string/FieldStringMarkdown';
import HtmlComment from '../../utils/HtmlComment';

const TextCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

/**
 * Renderer for `slot.element = { text: { body, wrapper? } }`.
 * `body` is treated as markdown — same renderer as the `FieldStringMarkdown`
 * display widget so links, headings, lists land with consistent styling.
 *
 * The `wrapper` enum decides what surrounds the body: `card` → MUI Card,
 * `plain` → inline Box, `none` → no wrapper. Default is `plain`. New wrapper
 * modes (`callout`, `quote`, …) land here as additional cases.
 */
export default function LayoutText({ text }: { text: IElementTextVariant }) {
    const wrapper = text.wrapper ?? 'plain';
    const body = text.body ?? '';
    const inner = <MarkdownRenderer>{body}</MarkdownRenderer>;
    return (
        <>
            <HtmlComment text="Layout Element: text" />
            {wrapper === 'card' && <TextCard><CardContent>{inner}</CardContent></TextCard>}
            {wrapper === 'plain' && <Box sx={{ width: '100%' }}>{inner}</Box>}
            {wrapper === 'none' && inner}
        </>
    );
}
