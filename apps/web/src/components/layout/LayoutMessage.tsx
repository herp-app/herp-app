import type { IElementMessageVariant } from 'herp-types';
import { Alert, AlertTitle } from "herp-ui";
import { Box, Card, CardContent, styled } from '@mui/material';
import Icon from '../../ui/Icon';
import useResolvedText from '../../app/dataContext/useResolvedText';
import HtmlComment from '../../utils/HtmlComment';

const MessageCard = styled(Card)(() => ({
    backgroundColor: 'inherit',
}));

/**
 * @file Renderer for `slot.element = { message: { severity, title?, body, icon?, wrapper? } }`.
 * A fuller MUI `Alert`: the `severity` drives the conventional icon + color
 * (overridable via `icon`); `title` / `body` are resolved through the
 * data context (useResolvedText, so `{{context(...)}}` works like in LayoutText).
 *
 * `wrapper`: `card` → MUI Card, `plain` → inline Box, `none` → no wrapper.
 */
export default function LayoutMessage({ message }: { message: IElementMessageVariant }) {
    const wrapper = message.wrapper ?? 'plain';
    const title = useResolvedText(message.title).text ?? '';
    const body = useResolvedText(message.body).text ?? '';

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
