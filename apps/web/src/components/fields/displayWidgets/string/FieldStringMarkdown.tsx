import type { BoxProps } from '@mui/material/Box';
import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IMenu, IValues } from 'herp-types';
import ReactMarkdown from 'markdown-to-jsx';
import Typography from '@mui/material/Typography';
import Link from '@mui/material/Link';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useConfiguration from '../../../../utils/useConfiguration';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';

interface IFieldStringMarkdownConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function MarkdownListItem(props: BoxProps) {
    return <Box component="li" sx={{ mt: 1, typography: 'body1' }} {...props} />;
}

/**
 * Override for the markdown `<a>` slot. When the href uses the
 * `herp-menu://<hid>?style=link|button` URL scheme (emitted by the
 * `menuLink` herp-expression resolver), render a navigation-aware link
 * or button instead of a plain anchor. Other links pass through to MUI
 * Link unchanged.
 */
function MarkdownAnchor({ href, children, ...rest }: { href?: string; children?: React.ReactNode } & Record<string, unknown>) {
    if (typeof href === 'string' && href.startsWith('herp-menu://')) {
        return <MenuLinkAnchor href={href}>{children}</MenuLinkAnchor>;
    }
    return <Link href={href} {...rest}>{children}</Link>;
}

function MenuLinkAnchor({ href, children }: { href: string; children?: React.ReactNode }) {
    const match = /^herp-menu:\/\/([^?]+)(?:\?style=(\w+))?/.exec(href);
    const menuHid = match?.[1] ?? '';
    const style = match?.[2] === 'button' ? 'button' : 'link';
    // Fetch the menu so navigation has the full IMenu (action + parent
    // hierarchy) — required by useTabNavigate.go.
    const { data: menu } = useConfiguration<IMenu>(menuHid ? `/menus/${menuHid}` : undefined);
    const { go } = useTabNavigate();
    const handleClick = (e: React.MouseEvent) => {
        e.preventDefault();
        if (menu) go(menu);
    };
    if (style === 'button') {
        return (
            <Button size="small" variant="outlined" onClick={handleClick} disabled={!menu}>
                {children}
            </Button>
        );
    }
    return (
        <Link onClick={handleClick} sx={{ cursor: menu ? 'pointer' : 'default' }}>
            {children}
        </Link>
    );
}

const options = {
    overrides: {
        h1: { component: Typography, props: { gutterBottom: true, variant: 'h4', component: 'h1' } },
        h2: { component: Typography, props: { gutterBottom: true, variant: 'h6', component: 'h2' } },
        h3: { component: Typography, props: { gutterBottom: true, variant: 'subtitle1' } },
        h4: { component: Typography, props: { gutterBottom: true, variant: 'caption', paragraph: true } },
        p: { component: Typography, props: { paragraph: true } },
        a: { component: MarkdownAnchor },
        li: { component: MarkdownListItem },
    },
};

export function MarkdownRenderer(props: any) {
    return <ReactMarkdown options={options} {...props} />;
}

export default function FieldStringMarkdown(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringMarkdownConfiguration>>) {
    const { field, display, widget } = props;
    const value = props.value ? String(props.value) : '';
    const labelMode = resolveDisplayLabel(widget, display);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringMarkdown " />
            <FieldDisplayLabel field={field} hasValue={!!value} mode={labelMode}>
                {value && <MarkdownRenderer>{value}</MarkdownRenderer>}
            </FieldDisplayLabel>
        </div>
    );
}
