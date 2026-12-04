import type { IElementTextVariant } from 'herp-types';
import { Box, Card, CardContent, styled } from '@mui/material';
import { MarkdownRenderer } from '../fields/displayWidgets/string/FieldStringMarkdown';
import useResolvedText from '../../app/dataContext/useResolvedText';
import HtmlComment from '../../utils/HtmlComment';

const TextCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

/**
 * @file Renderer for `slot.element = { text: { body, wrapper? } }`. Context pills in `body`
 * resolve like every text with pills (useResolvedText).
 * `body` is treated as markdown — same renderer as the `FieldStringMarkdown`
 * display widget so links, headings, lists land with consistent styling.
 *
 * The `wrapper` enum decides what surrounds the body: `card` → MUI Card,
 * `plain` → inline Box, `none` → no wrapper. Default is `plain`. New wrapper
 * modes (`callout`, `quote`, …) land here as additional cases.
 */
export default function LayoutText({ text }: { text: IElementTextVariant }) {
    const wrapper = text.wrapper ?? 'plain';
    // `{{context(<key>:<path>)}}` pills resolve against the surrounding data context.
    const body = useResolvedText(text.body).text ?? '';

    const inner = <MarkdownRenderer>{body}</MarkdownRenderer>;
    const marker = <HtmlComment text="ELEMENT: LayoutText" />;
    if (wrapper === 'card') {
        return <TextCard>{marker}<CardContent>{inner}</CardContent></TextCard>;
    }
    if (wrapper === 'none') {
        return <>{marker}{inner}</>;
    }
    return <Box sx={{ width: '100%' }}>{marker}{inner}</Box>;
}
