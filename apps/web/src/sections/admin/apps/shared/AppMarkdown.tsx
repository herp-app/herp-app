import { useMemo } from "react";
import { compiler } from "markdown-to-jsx";
import { Box, Link, Typography } from "@mui/material";
import { resolveRelativeRef } from "herp-types/utils";

/**
 * @file Markdown an app ships: release notes, the readme and the docs pages. Text a third party put
 * into a container image, opened by an administrator, so it never reaches what the rest of the ui
 * understands. Links go out only as http(s), in a new tab. A link to another page of the app
 * (`resolveLink`) navigates inside the tab. Images render only from the bytes the package shipped.
 *
 * One container style and plain elements, no Typography per element, so herp-ui can later swap the
 * style for a CSS module.
 */

interface AppMarkdownProps {
    markdown: string;
    /** The shipped images by their path inside the page's root, as data URIs. */
    images?: Map<string, string>;
    /** The folder of the page inside its root, '' at the root. Image refs resolve relative to it. */
    baseDir?: string;
    /** Turns a link into the page of the app it points at, or undefined when it points at none. */
    resolveLink?: (href: string) => string | undefined;
    /** Opens a page that `resolveLink` found. */
    onNavigate?: (page: string) => void;
}

/** The look of everything inside, in one place. */
const CONTAINER_STYLE = {
    typography: "body2",
    overflowWrap: "anywhere",
    "& h1": { typography: "h6", mt: 2, mb: 1 },
    "& h2": { typography: "subtitle1", fontWeight: 600, mt: 2, mb: 1 },
    "& h3, & h4, & h5, & h6": { typography: "subtitle2", mt: 1.5, mb: 0.5 },
    "& > :first-of-type": { mt: 0 },
    "& p": { mt: 0, mb: 1 },
    "& ul, & ol": { pl: 3, mt: 0, mb: 1 },
    "& pre": { overflow: "auto", p: 1, borderRadius: 1, bgcolor: "action.hover" },
    "& code": { fontFamily: "monospace", fontSize: "0.85em" },
    "& img": { display: "block", maxWidth: "100%", maxHeight: 360, borderRadius: 1, my: 1 },
    "& blockquote": { m: 0, mb: 1, pl: 1.5, borderLeft: 3, borderColor: "divider", color: "text.secondary" },
    "& table": { display: "block", overflow: "auto", borderCollapse: "collapse", mb: 1 },
    "& th, & td": { border: 1, borderColor: "divider", px: 1, py: 0.5 },
} as const;

/**
 * A link is a page of the app, an outbound http(s) link, or its own text. Not a link are
 * `javascript:` and every app-internal scheme the rest of the ui understands, like `herp-menu://`.
 */
function AppMarkdownAnchor({ href, children, resolveLink, onNavigate }: {
    href?: string;
    children?: React.ReactNode;
    resolveLink?: (href: string) => string | undefined;
    onNavigate?: (page: string) => void;
}) {
    const page = typeof href === "string" && resolveLink ? resolveLink(href) : undefined;
    if (page && onNavigate) {
        return <Link component="button" type="button" variant="body2" onClick={() => onNavigate(page)}>{children}</Link>;
    }
    if (typeof href === "string" && /^https?:\/\//i.test(href)) {
        return <Link href={href} target="_blank" rel="noopener noreferrer">{children}</Link>;
    }
    return <>{children}</>;
}

/**
 * An image renders only when the package itself ships it; anything else falls back to its alt text.
 *
 * Fetching an external URL would tell whoever built the image exactly when an administrator opened
 * the page, from which address. A relative ref resolves against the bytes the core read out of the
 * package (validated, size-capped) and renders from a `data:` URI: no request leaves this page.
 */
function AppMarkdownImage({ alt, src, images, baseDir }: { alt?: string; src?: string; images: Map<string, string>; baseDir: string }) {
    const path = src ? resolveRelativeRef(baseDir, src) : undefined;
    const shipped = path ? images.get(path) : undefined;
    if (shipped) {
        return <img src={shipped} alt={alt ?? ""} />;
    }
    if (!alt) {
        return null;
    }
    return <Typography variant="caption" color="text.disabled" component="span">[{alt}]</Typography>;
}

/**
 * A fenced code block's info string is not just a language name.
 *
 * markdown-to-jsx runs it through its HTML attribute parser and puts the result on the `<code>`
 * element — a path `disableParsingRawHTML` does not cover, because no raw HTML is involved. So
 * ```` ```txt style="background-image:url(https://…)" ```` would put an attacker-chosen inline style
 * into the reader's browser, and with it exactly the remote fetch {@link AppMarkdownImage} exists to
 * prevent. Only the code itself survives.
 */
function AppMarkdownCode({ children }: { children?: React.ReactNode }) {
    return <code>{children}</code>;
}

/**
 * Deliberately its own options object rather than the one behind `MarkdownRenderer`.
 *
 * That renderer resolves `herp-menu://` links into real menu lookups and workflow triggers and
 * rewrites `{{mention}}` templates — everything an app must not be able to reach.
 *
 * `disableParsingRawHTML` is the repo-wide rule and is not a package default: markdown-to-jsx turns
 * embedded HTML into elements unless told otherwise, and every new options object has to say so
 * again.
 */
function appMarkdownOptions({ images, baseDir, resolveLink, onNavigate }: Required<Pick<AppMarkdownProps, "images" | "baseDir">> & Pick<AppMarkdownProps, "resolveLink" | "onNavigate">) {
    return {
        disableParsingRawHTML: true,
        overrides: {
            a: { component: AppMarkdownAnchor, props: { resolveLink, onNavigate } },
            img: { component: AppMarkdownImage, props: { images, baseDir } },
            code: { component: AppMarkdownCode },
        },
    };
}

/**
 * CommonMark reads up to three leading spaces as insignificant; markdown-to-jsx does not, and a
 * note whose lines all carry the same accidental indent renders its headings as literal text. The
 * indent every non-blank line shares is removed (capped at three — four is a code block and stays
 * one); relative indentation, which nested lists depend on, survives.
 */
function dedent(markdown: string): string {
    const lines = markdown.split("\n");
    const indents = lines
        .filter((line) => line.trim().length > 0)
        .map((line) => (/^ */.exec(line) as RegExpExecArray)[0].length);
    const common = indents.length ? Math.min(3, ...indents) : 0;
    return common > 0 ? lines.map((line) => line.slice(common)).join("\n") : markdown;
}

const NO_IMAGES = new Map<string, string>();

/** One markdown text of an app. Compiled in a memo — `compiler` re-parses on every call. */
export default function AppMarkdown({ markdown, images = NO_IMAGES, baseDir = "", resolveLink, onNavigate }: AppMarkdownProps) {
    const options = useMemo(
        () => appMarkdownOptions({ images, baseDir, resolveLink, onNavigate }),
        [images, baseDir, resolveLink, onNavigate],
    );
    const content = useMemo(() => compiler(dedent(markdown), options), [markdown, options]);

    return <Box sx={CONTAINER_STYLE}>{content}</Box>;
}
