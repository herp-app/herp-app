import type { IParsedServiceRelease, IServiceReleaseImage } from "herp-types";
import { useMemo, useState } from "react";
import { compiler } from "markdown-to-jsx";
import { Box, Chip, Collapse, Link, ListItemButton, Typography } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../components/translation/Translation";

/** Package-shipped images by the path the notes reference, resolved to data: URIs. */
type ReleaseImageMap = Map<string, string>;

/**
 * Links in a release note point outwards, and only outwards.
 *
 * Anything that is not plain http(s) is rendered as its own text instead of a link — `javascript:`
 * most obviously, but also every app-internal scheme the rest of the UI understands. A release note
 * is text a third party shipped inside a container image and an administrator opens; it has no
 * business steering this application.
 */
function ReleaseNoteAnchor({ href, children, ...rest }: { href?: string; children?: React.ReactNode }) {
    const external = typeof href === "string" && /^https?:\/\//i.test(href);
    if (!external) {
        return <>{children}</>;
    }
    return <Link href={href} target="_blank" rel="noopener noreferrer" {...rest}>{children}</Link>;
}

/**
 * An image renders only when the package itself ships it; anything else falls back to its alt text.
 *
 * Fetching an external URL would tell whoever built the image exactly when an administrator opened
 * the review, from which address — a capability a changelog has no business having. A relative
 * reference resolves against the bytes the core read out of the package (validated, size-capped)
 * and renders from a `data:` URI: no request leaves this page for it.
 */
function ReleaseNoteImage({ alt, src, images }: { alt?: string; src?: string; images: ReleaseImageMap }) {
    const shipped = src ? images.get(src.replace(/^\.\//, "")) : undefined;
    if (shipped) {
        return <Box component="img" src={shipped} alt={alt ?? ""} sx={{ display: "block", maxWidth: "100%", maxHeight: 360, borderRadius: 1, my: 1 }} />;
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
 * into the reader's browser, and with it exactly the remote fetch {@link ReleaseNoteImage} exists to
 * prevent, plus a full-viewport overlay over the dialog the operator is deciding in. Only the code
 * itself survives.
 */
function ReleaseNoteCode({ children }: { children?: React.ReactNode }) {
    return <Box component="code" sx={{ typography: "caption", fontFamily: "monospace" }}>{children}</Box>;
}

/**
 * Deliberately its own options object rather than the one behind `MarkdownRenderer`.
 *
 * That renderer resolves `herp-menu://` links into real menu lookups and workflow triggers and
 * rewrites `{{mention}}` templates — everything a service must not be able to reach. This one
 * renders text, headings, lists and outbound links, and nothing else.
 *
 * `disableParsingRawHTML` is the repo-wide rule and is not a package default: markdown-to-jsx turns
 * embedded HTML into elements unless told otherwise, and every new options object has to say so
 * again.
 */
function releaseNoteOptions(images: ReleaseImageMap) {
    return {
        disableParsingRawHTML: true,
        overrides: {
            h1: { component: Typography, props: { gutterBottom: true, variant: "subtitle1", component: "h4" } },
            h2: { component: Typography, props: { gutterBottom: true, variant: "subtitle2", component: "h5" } },
            h3: { component: Typography, props: { gutterBottom: true, variant: "subtitle2", component: "h6" } },
            h4: { component: Typography, props: { gutterBottom: true, variant: "body2", component: "h6" } },
            p: { component: Typography, props: { variant: "body2", paragraph: true } },
            a: { component: ReleaseNoteAnchor },
            img: { component: ReleaseNoteImage, props: { images } },
            code: { component: ReleaseNoteCode },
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

/** The markdown of one note. Compiled in a memo — `compiler` re-parses on every call. */
function ReleaseNoteBody({ markdown, options }: { markdown: string; options: ReturnType<typeof releaseNoteOptions> }) {
    const content = useMemo(() => compiler(dedent(markdown), options), [markdown, options]);

    return (
        <Box sx={{ pl: 4, pr: 1, pb: 1, "& ul, & ol": { pl: 3, m: 0 }, "& li": { typography: "body2" } }}>
            {content}
        </Box>
    );
}

/**
 * One version's notes as a collapsible node: the version, what the service calls the release, and a
 * badge when it says the change is breaking.
 */
function ReleaseNode({ release, initiallyOpen, options }: { release: IParsedServiceRelease; initiallyOpen: boolean; options: ReturnType<typeof releaseNoteOptions> }) {
    const [open, setOpen] = useState(initiallyOpen);
    const t = useT();

    return (
        <Box>
            <ListItemButton onClick={() => setOpen((value) => !value)} sx={{ px: 0, py: 0.25 }}>
                <ChevronRightIcon
                    fontSize="small"
                    sx={{ mr: 0.5, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                />
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="body2">{release.version}</Typography>
                    {(release.title || release.date) && (
                        <Typography variant="caption" color="text.secondary">
                            {[release.title, release.date].filter(Boolean).join(" · ")}
                        </Typography>
                    )}
                </Box>
                {release.breaking && (
                    <Chip size="small" variant="outlined" color="warning" label={t("Needs attention")} />
                )}
            </ListItemButton>
            <Collapse in={open}>
                {release.body.trim()
                    ? <ReleaseNoteBody markdown={release.body} options={options} />
                    : (
                        <Typography variant="caption" color="text.secondary" sx={{ pl: 4 }}>
                            {t("This version ships no notes.")}
                        </Typography>
                    )}
            </Collapse>
        </Box>
    );
}

/**
 * What the service says about the versions this step covers, newest first.
 *
 * The newest is open to begin with — it is the one the operator is deciding about; the ones below
 * are the path that leads there and are read only when something looks off.
 */
export default function ServiceReleaseNotes({ releases, images }: { releases: Array<IParsedServiceRelease>; images?: Array<IServiceReleaseImage> }) {
    const options = useMemo(
        () => releaseNoteOptions(new Map((images ?? []).map((image) => [image.path, `data:${image.mimeType};base64,${image.content}`]))),
        [images],
    );

    return (
        <Box>
            {releases.map((release, index) => (
                <ReleaseNode key={release.version} release={release} initiallyOpen={index === 0} options={options} />
            ))}
        </Box>
    );
}
