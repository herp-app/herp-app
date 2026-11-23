import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IMenu, IValues } from 'herp-types';
import { Button, Icon, Text, Tooltip, type TextProps } from 'herp-ui';
import ReactMarkdown from 'markdown-to-jsx';
import { createContext, useContext } from 'react';
import { decodeNumericEntities } from '../../../../utils/markdownText';
// MUI Link stays until the markdown renderer's plain links are migrated on their own; the menu
// buttons and the tooltips are herp-ui.
import Link from '@mui/material/Link';
import useWorkflowMenuTrigger from '../../../menus/useWorkflowMenuTrigger';
import WorkflowTriggerStatusIcon from '../../../menus/WorkflowTriggerStatusIcon';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useConfiguration from '../../../../utils/useConfiguration';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';
import styles from './FieldStringMarkdown.module.css';

/**
 * @file Markdown display widget of a string field and the shared `MarkdownRenderer`: renders stored
 * markdown (raw HTML off) with herp-ui text styles for headings, paragraphs and list items, mention
 * pills and `herp-menu://` navigation links / workflow buttons. A menu button is a herp-ui outlined
 * Button with the menu's icon and the workflow's run status; a host such as the sidebar rail lets it
 * take the full width (`MenuButtonFullWidthContext`), where the buttons stack as a list of actions.
 */

/** Set by a host (the sidebar rail's sections) whose menu buttons take the full width, left aligned. */
export const MenuButtonFullWidthContext = createContext(false);

interface IFieldStringMarkdownConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function MarkdownListItem({ className, ...props }: TextProps) {
    return <Text variant="body1" component="li" className={[styles.listItem, className].filter(Boolean).join(' ')} {...props} />;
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
    if (typeof href === 'string' && href.startsWith('herp-mention://')) {
        return <MentionPill>{children}</MentionPill>;
    }
    return <Link href={href} {...rest}>{children}</Link>;
}

/** Inline mention pill for the read-only renderer — mirrors the editor pill
 *  (primary background + `@` icon + username). */
function MentionPill({ children }: { children?: React.ReactNode }) {
    return (
        <span className={styles.mentionPill}>
            <Icon name="alternate_email" className={styles.mentionIcon} />
            {children}
        </span>
    );
}

function MenuLinkAnchor({ href, children }: { href: string; children?: React.ReactNode }) {
    const match = /^herp-menu:\/\/([^?]+)(?:\?style=(\w+))?/.exec(href);
    const menuHid = match?.[1] ?? '';
    const style = match?.[2] === 'button' ? 'button' : 'link';
    // Fetch the menu so navigation has the full IMenu (action + parent
    // hierarchy) — required by useTabNavigate.go.
    const { data: menu } = useConfiguration<IMenu>(menuHid ? `/menus/${menuHid}` : undefined);
    const { go } = useTabNavigate();
    const fullWidth = useContext(MenuButtonFullWidthContext);
    // Workflow arm: the link fires the trigger instead of navigating (record
    // from the surrounding data context, entity gate, live run status in the
    // tooltip). Inert for every other arm.
    const workflowTrigger = useWorkflowMenuTrigger(menu);
    const isWorkflow = workflowTrigger.isWorkflowAction;
    const disabled = !menu || (isWorkflow && workflowTrigger.disabled);
    const handleClick = (e: React.MouseEvent) => {
        e.preventDefault();
        if (!menu || disabled) return;
        if (isWorkflow) workflowTrigger.start();
        else go(menu);
    };
    if (isWorkflow && !workflowTrigger.visible) {
        // No execute permission — render the text without an action.
        return <>{children}</>;
    }
    const statusIcon = isWorkflow ? <WorkflowTriggerStatusIcon status={workflowTrigger.status} /> : null;
    const anchor = style === 'button'
        ? (
            <Button
                variant="outlined"
                size={fullWidth ? 'medium' : 'small'}
                fullWidth={fullWidth}
                className={fullWidth ? styles.menuButtonFull : undefined}
                startIcon={menu?.icon ? <Icon name={menu.icon} size="md" /> : undefined}
                endIcon={statusIcon ?? undefined}
                disabled={disabled}
                focusableWhenDisabled
                onClick={handleClick}
            >
                {children}
            </Button>
        )
        : (
            <Link
                onClick={handleClick}
                sx={{
                    cursor: !disabled ? 'pointer' : 'default',
                    opacity: disabled ? 0.6 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.5,
                }}
            >
                {children}
                {statusIcon}
            </Link>
        );
    if (isWorkflow && workflowTrigger.tooltip) {
        return <Tooltip title={workflowTrigger.tooltip}>{anchor}</Tooltip>;
    }
    return anchor;
}

/**
 * A fenced code block's info string is not just a language name: markdown-to-jsx runs it through its
 * HTML attribute parser and puts the result on the `<code>` element. `disableParsingRawHTML` does
 * not cover that path — no raw HTML is involved — so ```` ```txt style="background-image:url(…)" ````
 * would put an attacker-chosen inline style, and with it a remote fetch and a full-viewport overlay,
 * into the browser of whoever opens the text. Only the code itself survives.
 */
function MarkdownCode({ children }: { children?: React.ReactNode }) {
    return <code>{children}</code>;
}

const options = {
    // Markdown here is content someone else wrote — a comment, a text field, a timeline entry, a
    // release note shipped inside an app image — and it is rendered in the browser of whoever
    // opens it, often an administrator. markdown-to-jsx parses embedded HTML into elements by
    // default; React happens to drop the obvious vectors (a string `onerror` is not attached as a
    // handler), but that is a side effect of React internals rather than a boundary anyone
    // designed, and it holds per attribute, per override and per React version. Off entirely.
    disableParsingRawHTML: true,
    overrides: {
        // markdown-to-jsx merges an override's className with its own, so the gutters survive.
        h1: { component: Text, props: { variant: 'h4', component: 'h1', className: styles.gutterBottom } },
        h2: { component: Text, props: { variant: 'h6', component: 'h2', className: styles.gutterBottom } },
        h3: { component: Text, props: { variant: 'subtitle1', className: styles.gutterBottom } },
        h4: { component: Text, props: { variant: 'caption', component: 'p', className: styles.paragraph } },
        p: { component: Text, props: { variant: 'body1', className: styles.paragraph } },
        a: { component: MarkdownAnchor },
        li: { component: MarkdownListItem },
        code: { component: MarkdownCode },
    },
};

// `{{mention(<hid>;<username>)}}` → a markdown link the anchor override renders
// as a pill. Link text is the username (no `@` — the pill's icon supplies it).
const MENTION_RE = /\{\{mention\(([^;}]+)(?:;([^}]*))?\)\}\}/g;
function transformMentions(md: string): string {
    return md.replace(MENTION_RE, (_m, hid: string, label?: string) =>
        `[${(label || hid).trim()}](herp-mention://${hid.trim()})`);
}

// `{{menuLink(<menuHid>;<text>;<style>)}}` → a markdown link with the
// `herp-menu://` scheme the anchor override renders as a navigation link/button.
// Mirrors the herp-expressions `menuLink` resolver so a stored comment body that
// carries the raw template still renders a real link in read-only views.
const MENULINK_RE = /\{\{menuLink\(([^;}]+);([^;}]*);([^}]*)\)\}\}/g;
function transformMenuLinks(md: string): string {
    return md.replace(MENULINK_RE, (_m, menuHid: string, text: string, style: string) =>
        `[${(text || menuHid).trim()}](herp-menu://${menuHid.trim()}?style=${(style || 'link').trim()})`);
}

export function MarkdownRenderer({ children, ...rest }: { children?: React.ReactNode } & Record<string, unknown>) {
    // Numeric character references (`&#x20;` from the editor's serializer) are
    // decoded first: markdown-to-jsx renders them literally otherwise, and
    // stored texts still carry them.
    const content = typeof children === 'string' ? transformMenuLinks(transformMentions(decodeNumericEntities(children))) : children;
    return <ReactMarkdown options={options} {...rest}>{content as string}</ReactMarkdown>;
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
