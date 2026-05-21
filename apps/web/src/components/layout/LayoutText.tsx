import type { IElementTextVariant, IValues } from 'herp-types';
import { Box, Card, CardContent, styled } from '@mui/material';
import { hasExpressions } from 'herp-expressions';
import { useMemo } from 'react';
import { MarkdownRenderer } from '../fields/displayWidgets/string/FieldStringMarkdown';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';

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
    const rawBody = text.body ?? '';

    // Resolve `{{context(<key>:<path>)}}` templates against the surrounding
    // data-context chain (`formValues`, `contentValues`, etc — whichever
    // hosts above set up via `useDataContextSet`). Skip the work for static
    // text — calling the resolver always returns a fresh ref due to chain
    // semantics, which would otherwise rebuild on every render.
    // The resolver hook walks `IValues`-shaped trees and resolves every
    // string leaf via herp-expressions. We feed it a single-key wrapper
    // and pull `body` back out. `_hid` is required by `IValues` typing but
    // unused by the resolver — pass an empty marker.
    const resolveInput = useMemo<IValues | undefined>(
        () => (hasExpressions(rawBody) ? ({ _hid: '__LayoutText__', body: rawBody } as IValues) : undefined),
        [rawBody],
    );
    const { resolved } = useDataContextResolver<IValues & { body?: string }>(resolveInput);
    const body = (typeof resolved?.body === 'string' ? resolved.body : undefined) ?? rawBody;

    const inner = <MarkdownRenderer>{body}</MarkdownRenderer>;
    // No `HtmlComment` here — see `LayoutDisplay` for the longer note. The
    // utility rewrites a `<div>` into a comment node via `outerHTML` in a
    // useEffect, leaving React's fiber tree pointing at a node that no
    // longer exists. On heavy unmount cascades that throws
    // `Node.removeChild: not a child` and takes the root down.
    if (wrapper === 'card') {
        return <TextCard><CardContent>{inner}</CardContent></TextCard>;
    }
    if (wrapper === 'none') {
        return <>{inner}</>;
    }
    return <Box sx={{ width: '100%' }}>{inner}</Box>;
}
