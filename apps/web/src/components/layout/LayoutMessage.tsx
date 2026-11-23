import type { IElementMessageVariant, IValues } from 'herp-types';
import { Alert, AlertTitle } from "herp-ui";
import { Box, Card, CardContent, styled } from '@mui/material';
import { hasExpressions } from 'herp-expressions';
import { useMemo } from 'react';
import Icon from '../../ui/Icon';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';
import HtmlComment from '../../utils/HtmlComment';

const MessageCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

/**
 * Renderer for `slot.element = { message: { severity, title?, body, icon?, wrapper? } }`.
 * A fuller MUI `Alert`: the `severity` drives the conventional icon + color
 * (overridable via `icon`); `title` / `body` are resolved through the
 * data-context (so `{{context(...)}}` works, same path as LayoutText).
 *
 * `wrapper`: `card` → MUI Card, `plain` → inline Box, `none` → no wrapper.
 */
export default function LayoutMessage({ message }: { message: IElementMessageVariant }) {
    const wrapper = message.wrapper ?? 'plain';
    const rawTitle = message.title ?? '';
    const rawBody = message.body ?? '';

    // Resolve expression templates; skip when both are static (mirrors LayoutText).
    const resolveInput = useMemo<IValues | undefined>(
        () => (hasExpressions(rawTitle) || hasExpressions(rawBody)
            ? ({ _hid: '__LayoutMessage__', title: rawTitle, body: rawBody } as IValues)
            : undefined),
        [rawTitle, rawBody],
    );
    const { resolved } = useDataContextResolver<IValues & { title?: string; body?: string }>(resolveInput);
    const title = (typeof resolved?.title === 'string' ? resolved.title : undefined) ?? rawTitle;
    const body = (typeof resolved?.body === 'string' ? resolved.body : undefined) ?? rawBody;

    const alert = (
        <Alert
            severity={message.severity}
            // Undefined icon → MUI renders the severity's default icon.
            icon={message.icon ? <Icon>{message.icon}</Icon> : undefined}
        >
            {title ? <AlertTitle>{title}</AlertTitle> : null}
            {body}
        </Alert>
    );
    const marker = <HtmlComment text="ELEMENT: LayoutMessage" />;

    if (wrapper === 'card') {
        return <MessageCard>{marker}<CardContent>{alert}</CardContent></MessageCard>;
    }
    if (wrapper === 'none') {
        return <>{marker}{alert}</>;
    }
    return <Box sx={{ width: '100%' }}>{marker}{alert}</Box>;
}
