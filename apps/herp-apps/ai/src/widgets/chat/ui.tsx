import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { Alert, Button, CircularProgress, Collapse, Icon, IconButton, Link, Stack, Text, TextField, Tooltip } from "herp-ui";
import Markdown, { RuleType, type MarkdownToJSX } from "markdown-to-jsx";
import { isRecordHid, markRecordHids, recordTypeLabel } from "./recordLinks.js";
import styles from "./ui.module.css";

/**
 * @file The look of the palette panel's chat: every piece the chat is drawn with, and the only file
 * of the chat that imports the kit (herp-ui, the host's components). What the kit's parts do not
 * cover is a class in ui.module.css, from token variables only. The pieces hold no chat logic and no
 * text of their own; the labels come from the caller, already translated. An answer is markdown from
 * a model that also read tool results, so it is shown with care: no raw HTML, no pictures loaded
 * from the internet, and links only to web and mail addresses, opened in a new tab. A record hid in
 * an answer is a link that opens the record through the `RecordLinks` the panel provides; without
 * them the hid stays code.
 */

/** What a record link does (the panel opens the record), and the title the link shows on hover. */
export interface IRecordLinks {
    open(hid: string): void;
    title: string;
}

/** The record links of the panel the answer is shown in; nothing outside a panel. */
export const RecordLinks = createContext<IRecordLinks | null>(null);

/** True inside a link of the answer, where a record link would be a link in a link. */
const InsideLink = createContext(false);

/** A record hid as a link that opens the record: its entity name with an icon, the hid on hover. */
function RecordLink({ hid, children }: { hid: string; children?: ReactNode }) {
    const links = useContext(RecordLinks);
    const inside = useContext(InsideLink);
    if (!links || inside) return children ? <>{children}</> : <code>{hid}</code>;
    return (
        <Link component="button" underline="hover" onClick={() => links.open(hid)} title={`${links.title}: ${hid}`} className={styles.recordLink}>
            <Icon name="open_in_new" size="sm" className={styles.recordIcon} />
            {children ?? recordTypeLabel(hid)}
        </Link>
    );
}

/** The frame of the chat: the messages above, the composer below. */
export function ChatFrame({ children }: { children: ReactNode }) {
    return <Stack spacing={1.5} className={styles.frame}>{children}</Stack>;
}

/** How near the bottom still counts as "reading the newest message", in pixels. */
const PINNED_WITHIN = 64;

/**
 * The scrolling list of messages. It stays at the newest message while the user is there, and
 * leaves the place alone once the user scrolled up. `stamp` changes whenever the content grows.
 */
export function MessageScroller({ stamp, children }: { stamp: string; children: ReactNode }) {
    const box = useRef<HTMLDivElement | null>(null);
    const pinned = useRef(true);
    const onScroll = useCallback(() => {
        const element = box.current;
        if (element) pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight <= PINNED_WITHIN;
    }, []);
    useEffect(() => {
        const element = box.current;
        if (element && pinned.current) element.scrollTop = element.scrollHeight;
    }, [stamp]);
    return (
        <div ref={box} onScroll={onScroll} className={styles.scroller}>
            <Stack spacing={1}>{children}</Stack>
        </div>
    );
}

/** A short line for an empty chat, or below a message. */
export function Hint({ children }: { children: ReactNode }) {
    return <Text variant="caption" color="muted">{children}</Text>;
}

/** What the user wrote, as typed. */
export function UserBubble({ text }: { text: string }) {
    return (
        <div className={styles.userBubble}>
            <Text variant="body2" className={styles.typed}>{text}</Text>
        </div>
    );
}

/** Only links a user can follow safely get an address. */
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }) {
    if (isRecordHid(href)) return <RecordLink hid={href}><InsideLink.Provider value={true}>{children}</InsideLink.Provider></RecordLink>;
    if (!href || !SAFE_LINK.test(href)) return <>{children}</>;
    return <Link href={href} target="_blank" rel="noopener noreferrer"><InsideLink.Provider value={true}>{children}</InsideLink.Provider></Link>;
}

/**
 * A picture is never loaded: its address could carry data out of herp to a server the model was
 * talked into naming. The description shows instead, as a link the user may follow.
 */
function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
    return <MarkdownLink href={src}>{alt || src || ""}</MarkdownLink>;
}

/** A code block's info string would become attributes of the element; only the code is kept. */
function MarkdownCode({ children }: { children?: ReactNode }) {
    return <code>{children}</code>;
}

function MarkdownPre({ children }: { children?: ReactNode }) {
    return <pre className={styles.codeBlock}>{children}</pre>;
}

const paragraph = { component: Text, props: { variant: "body2", className: styles.paragraph } };
const heading = { component: Text, props: { variant: "subtitle2", component: "p", className: styles.heading } };

/** A code span that holds only a record hid is the record's link. */
const renderRule: MarkdownToJSX.Options["renderRule"] = (next, node, _renderChildren, state) => {
    if (node.type === RuleType.codeInline && isRecordHid(node.text)) return <RecordLink key={state.key} hid={node.text} />;
    return next();
};

const MARKDOWN_OPTIONS: Partial<MarkdownToJSX.Options> = {
    // The text comes from a model: embedded HTML is shown as text, never turned into elements.
    disableParsingRawHTML: true,
    forceBlock: true,
    renderRule,
    overrides: {
        p: paragraph,
        h1: heading,
        h2: heading,
        h3: heading,
        h4: heading,
        h5: heading,
        h6: heading,
        a: { component: MarkdownLink },
        img: { component: MarkdownImage },
        code: { component: MarkdownCode },
        pre: { component: MarkdownPre },
    },
};

/** An answer of the assistant: markdown, with an optional line below it. */
export function AssistantBubble({ text, note }: { text: string; note?: ReactNode }) {
    return (
        <div className={styles.assistantBubble}>
            <Markdown options={MARKDOWN_OPTIONS}>{markRecordHids(text)}</Markdown>
            {note ? <div className={styles.note}><Hint>{note}</Hint></div> : null}
        </div>
    );
}

/** Where a tool call stands: a running one, or how it or its turn ended. */
export type ToolLineState = "running" | "done" | "error" | "stopped";

/** One tool the assistant used: its title and how the call went. */
export function ToolLine({ title, state, stateLabel }: { title: string; state: ToolLineState; stateLabel: string }) {
    const icon = state === "running" ? <CircularProgress size={12} aria-label={stateLabel} />
        : state === "done" ? <Icon name="check" size="sm" className={styles.iconDone} />
            : state === "error" ? <Icon name="error_outline" size="sm" className={styles.iconError} />
                : <Icon name="block" size="sm" className={styles.iconStopped} />;
    return (
        <Tooltip title={stateLabel} placement="right">
            <Stack direction="row" spacing={1} alignItems="center" className={styles.toolLine}>
                {icon}
                <Text variant="caption">{title}</Text>
            </Stack>
        </Tooltip>
    );
}

/** The line that says the assistant is thinking; a click shows the thoughts so far. */
export function ThinkingLine({ label, text, active }: { label: string; text: string; active: boolean }) {
    const [open, setOpen] = useState(false);
    const toggle = useCallback(() => setOpen((shown) => !shown), []);
    return (
        <div className={styles.thinking}>
            <Stack direction="row" spacing={1} alignItems="center">
                {active ? <CircularProgress size={12} aria-label={label} /> : null}
                <Text variant="caption">{label}</Text>
                {text ? (
                    <IconButton size="small" color="inherit" onClick={toggle} aria-label={label} aria-expanded={open} className={styles.thinkingToggle}>
                        <Icon name="expand_more" size="sm" className={styles.chevron} data-open={open ? "" : undefined} />
                    </IconButton>
                ) : null}
            </Stack>
            <Collapse in={open && text !== ""} unmountOnExit>
                <Text variant="caption" component="div" className={styles.thoughts}>{text}</Text>
            </Collapse>
        </div>
    );
}

/** A failure inside the chat, with an optional button to try again. `warning` for one that is no fault (not set up, wait). */
export function ErrorLine({ message, actionLabel, onAction, severity = "error" }: { message: string; actionLabel?: string; onAction?: () => void; severity?: "error" | "warning" }) {
    return (
        <Alert
            severity={severity}
            action={actionLabel && onAction ? <Button color="inherit" size="small" onClick={onAction}>{actionLabel}</Button> : undefined}
        >
            {message}
        </Alert>
    );
}

/** A note inside the chat that is no failure. */
export function InfoLine({ message }: { message: string }) {
    return <Alert severity="info">{message}</Alert>;
}

export interface IComposerFieldProps {
    value: string;
    onChange(text: string): void;
    onSend(): void;
    onStop(): void;
    /** An answer is on its way: the button stops it and nothing can be sent. */
    busy: boolean;
    /** The answer cannot be stopped right now: it has not started yet, or a stop is on its way. */
    stopDisabled: boolean;
    placeholder: string;
    sendLabel: string;
    stopLabel: string;
    /** The text field, for the caller to focus. */
    inputRef?: Ref<HTMLInputElement>;
}

/**
 * The text field with one round button at its end: send (an arrow in a filled circle), or stop (a
 * square in a filled circle) while an answer is written, at the same place. herp-ui's IconButton
 * has no filled variant, so the filled circle is the icon itself. Enter sends, Shift+Enter breaks
 * the line.
 */
export function ComposerField(props: IComposerFieldProps) {
    const { value, onChange, onSend, onStop, busy, stopDisabled, placeholder, sendLabel, stopLabel, inputRef } = props;
    const onKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
        // Enter also confirms a word in an input method editor; that is no send.
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!busy) onSend();
    }, [busy, onSend]);
    return (
        <Stack direction="row" spacing={1} alignItems="flex-end">
            <TextField
                ref={inputRef}
                value={value}
                onValueChange={onChange}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                aria-label={placeholder}
                multiline
                autoResize
                rows={1}
                maxRows={8}
                size="small"
                className={styles.composerField}
            />
            {busy ? (
                <Tooltip title={stopLabel}>
                    <span>
                        <IconButton color="primary" onClick={onStop} disabled={stopDisabled} aria-label={stopLabel} className={styles.roundAction}><Icon name="stop_circle" size="lg" /></IconButton>
                    </span>
                </Tooltip>
            ) : (
                <Tooltip title={sendLabel}>
                    <span>
                        <IconButton color="primary" onClick={onSend} disabled={value.trim() === ""} aria-label={sendLabel} className={styles.roundAction}><Icon name="arrow_circle_up" size="lg" /></IconButton>
                    </span>
                </Tooltip>
            )}
        </Stack>
    );
}

/**
 * The small button that starts over (a new question without the earlier ones), at the top right of
 * the panel, with its label as tooltip.
 */
export function StartOverButton({ label, onClick }: { label: string; onClick(): void }) {
    return (
        <div className={styles.panelBar}>
            <Tooltip title={label}>
                <IconButton size="small" onClick={onClick} aria-label={label}><Icon name="add_comment" size="md" /></IconButton>
            </Tooltip>
        </div>
    );
}
