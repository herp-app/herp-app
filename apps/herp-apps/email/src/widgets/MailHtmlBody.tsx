import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Stack, Tooltip } from "@mui/material";
import { useAppQuery, useMergedDataContext, useT, type DisplayWidgetProps } from "herp-widget";
import { frameDocument, prepareBody } from "../bodies/bodyHtml.js";
import { hostMail, type IHostMail } from "./hostMail.js";
import MailBody from "./MailBody.js";

/**
 * @file The `mailHtmlBody` display widget: a mail as its sender wrote it — its html, read live from
 * the mail server through the app (inline pictures written in), in a sandboxed frame. Nothing in
 * the frame runs, submits or navigates herp; links open a new tab, pictures from the internet
 * load on "Load images" only. The quoted history at the end is folded behind "…". Until the html
 * is there — and for a mail without one, or one the server cannot give — the field's text shows,
 * as the `mailBody` widget shows it. A mail gone from its mail server (the app answers 410, or
 * `gone: true` with the html herp stored) gets a short note above it.
 */

const APP = "email.herp.app";

/**
 * What the frame may do: open links in a new tab outside the sandbox (a web page works there).
 * Same origin only so herp can measure the frame's height — without scripts nothing in the frame
 * can make use of it. No scripts, forms, top navigation or downloads.
 */
const SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";

/** Room for a horizontal scroll bar, when the mail is wider than the frame. */
const SCROLLBAR = 18;

/** What the app answers for a mail's body. */
interface IBodyAnswer {
    html?: string;
    gone?: boolean;
}

/** True when the request failed because the mail is gone from its mail server. */
function goneError(error: unknown): boolean {
    return (error as { response?: { status?: unknown } } | null)?.response?.status === 410;
}

/** The body of the mail in the data context; its state (quote shown, pictures loaded) starts over for another mail. */
export default function MailHtmlBody(props: DisplayWidgetProps<string | null>) {
    const mail = hostMail(useMergedDataContext());
    return <HtmlBody key={`${mail.hid ?? ""}|${mail.tenant ?? ""}`} {...props} mail={mail} />;
}

function HtmlBody(props: DisplayWidgetProps<string | null> & { mail: IHostMail }) {
    const { mail, ...widgetProps } = props;
    const t = useT();
    const params = useMemo(() => (mail.tenant ? { tenant: mail.tenant } : undefined), [mail.tenant]);
    // A mail never changes: read once per session (the app keeps it a while too).
    const { data, error } = useAppQuery<IBodyAnswer>({ appName: APP, path: `/mails/${mail.hid ?? ""}/body`, params, enabled: !!mail.hid, staleTime: Infinity });
    const prepared = useMemo(() => (data?.html ? prepareBody(new DOMParser().parseFromString(data.html, "text/html")) : undefined), [data?.html]);
    const [showQuote, setShowQuote] = useState(false);
    const [loadImages, setLoadImages] = useState(false);
    const srcDoc = useMemo(() => (prepared ? frameDocument(prepared, { showQuote, loadImages }) : undefined), [prepared, showQuote, loadImages]);

    const gone = data?.gone === true || goneError(error);
    const goneNote = gone ? <Alert severity="info" sx={{ width: "100%", boxSizing: "border-box" }}>{t("This mail is no longer on the mail server")}</Alert> : null;

    if (!prepared || !srcDoc) {
        if (!goneNote) return <MailBody {...widgetProps} />;
        return (
            <Stack spacing={0.5} sx={{ width: "100%" }}>
                {goneNote}
                <MailBody {...widgetProps} />
            </Stack>
        );
    }
    const offerImages = prepared.externalImages && !loadImages;
    return (
        <Stack spacing={0.5} alignItems="flex-start" sx={{ width: "100%" }}>
            {goneNote}
            <MailFrame srcDoc={srcDoc} title={t("Mail")} />
            {prepared.hasQuote || offerImages ? (
                <Stack direction="row" spacing={1}>
                    {prepared.hasQuote ? (
                        <Tooltip title={showQuote ? t("Hide quoted text") : t("Show quoted text")}>
                            <Button size="small" variant="outlined" onClick={() => setShowQuote((shown) => !shown)} sx={{ minWidth: 0, px: 1, py: 0, lineHeight: 1.4 }}>…</Button>
                        </Tooltip>
                    ) : null}
                    {offerImages ? <Button size="small" onClick={() => setLoadImages(true)} sx={{ py: 0 }}>{t("Load images")}</Button> : null}
                </Stack>
            ) : null}
        </Stack>
    );
}

/**
 * The sandboxed frame, as high as the mail in it. Without scripts its content changes size only
 * with its width and its pictures: measured once it loaded (pictures included) and whenever the
 * frame gets wider or narrower. A new document — the quote shown, pictures allowed — loads anew.
 */
function MailFrame({ srcDoc, title }: { srcDoc: string; title: string }) {
    const ref = useRef<HTMLIFrameElement>(null);
    const [height, setHeight] = useState(120);

    useEffect(() => {
        const frame = ref.current;
        if (!frame) return undefined;
        const measure = () => {
            const doc = frame.contentDocument;
            if (!doc?.documentElement || !doc.body) return;
            const root = doc.documentElement;
            const content = Math.max(root.getBoundingClientRect().height, doc.body.scrollHeight);
            setHeight(Math.ceil(content) + (root.scrollWidth > root.clientWidth ? SCROLLBAR : 0));
        };
        let width = frame.clientWidth;
        const resized = new ResizeObserver(() => {
            if (frame.clientWidth === width) return;
            width = frame.clientWidth;
            measure();
        });
        resized.observe(frame);
        frame.addEventListener("load", measure);
        measure();
        return () => {
            resized.disconnect();
            frame.removeEventListener("load", measure);
        };
    }, []);

    return (
        <Box sx={{ width: "100%", bgcolor: "#fff", borderRadius: 1, overflow: "hidden", border: 1, borderColor: "divider" }}>
            <iframe
                ref={ref}
                title={title}
                srcDoc={srcDoc}
                sandbox={SANDBOX}
                referrerPolicy="no-referrer"
                style={{ display: "block", width: "100%", height, border: 0 }}
            />
        </Box>
    );
}
