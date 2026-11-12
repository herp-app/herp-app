import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import { T, useAppApi, useFormAllFields, type InputWidgetProps } from "herp-widget";
import { parseOverrides, serializeOverrides } from "./overrides.js";

/**
 * @file The `mailPreview` input widget of the ask-user step: shows an e-mail as
 * it will be sent — subject above, the html below with its images inlined —
 * and lets the editor type into the template's slots. The field value is the
 * edited texts, which the workflow hands to the sendMail node as `overrides`.
 * With `formFields`, other fields of the same form (a reply's subject and
 * text) feed the template live: each one lands at its scope path, and the
 * preview follows once typing pauses.
 */

export interface MailPreviewConfiguration {
    /** Name of the rendering app (defaults to email.herp.app). */
    appName?: string;
    /** Machine name of the template to preview — read in `tenant`. */
    templateKey?: string;
    /** An exact template record instead of the key. */
    template?: string;
    /** Tenant the template and its images are read in. */
    tenant?: string;
    /**
     * The record the mail is about. Put here by the workflow — the ask-user
     * step resolves `{{context(nodes:/document/content;)}}` into the widget's
     * configuration — so the preview shows exactly the data the mail will get,
     * read with the job's permissions, and this app needs no read rights.
     */
    data?: unknown;
    /** Further named sources for the template, resolved per run like `data`. A reply's preview gets
     *  the mail it answers here as `parent`, which sendMail adds by itself. */
    scopes?: Record<string, unknown>;
    /** The same value the workflow wires into sendMail's `currentUser` input — a signature reads it. */
    currentUser?: unknown;
    /**
     * Fields of the same form the template reads while they are typed, by scope path:
     * `{ "reply.subject": "subject", "reply.text": "text" }` puts the form's `subject` field at
     * `reply.subject` of the scopes. The workflow hands sendMail the same values as `scopes`.
     */
    formFields?: Record<string, string>;
}

type Props = InputWidgetProps<string, MailPreviewConfiguration>;

/** The app's /api/preview answer. */
interface PreviewResponse {
    subject: string;
    html: string;
    /** What the block registry finds wrong with the template. */
    issues?: string[];
}

const DEFAULT_APP = "email.herp.app";
/** How long typing may go on before the field value follows. */
const EDIT_DELAY_MS = 300;
/** How long typing in another field may pause before the preview is rendered again. */
const FORM_FIELDS_DELAY_MS = 600;

/** Path segments that would write into an object's prototype instead of the scopes. */
const UNSAFE_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The values of the mapped form fields, by scope path. A field the form does not have (yet — the
 * form registers its fields as they render) reads empty: its scope is there all the same, so a
 * template that requires it renders instead of failing for a moment.
 */
function formFieldValues(formFields: unknown, fields: Record<string, { value: unknown } | undefined>): Record<string, unknown> {
    if (!isRecord(formFields)) return {};
    const values: Record<string, unknown> = {};
    for (const [path, key] of Object.entries(formFields)) {
        values[path] = (typeof key === "string" ? fields[key]?.value : undefined) ?? null;
    }
    return values;
}

/** The scopes with each value set at its path ("reply.text" → scopes.reply.text); the configured objects stay untouched. */
function mergeAtPaths(scopes: unknown, values: Record<string, unknown>): unknown {
    const entries = Object.entries(values);
    if (entries.length === 0) return scopes;
    const merged: Record<string, unknown> = isRecord(scopes) ? { ...scopes } : {};
    for (const [path, value] of entries) {
        const segments = path.split(".").map((segment) => segment.trim()).filter((segment) => segment.length > 0);
        const last = segments.pop();
        if (last === undefined || UNSAFE_SEGMENTS.has(last) || segments.some((segment) => UNSAFE_SEGMENTS.has(segment))) continue;
        let target = merged;
        for (const segment of segments) {
            const current = target[segment];
            const next: Record<string, unknown> = isRecord(current) ? { ...current } : {};
            target[segment] = next;
            target = next;
        }
        target[last] = value;
    }
    return merged;
}

/**
 * The body of the mail's html: the head, title and preheader are not part of what the reader sees.
 * Only the hidden preheader goes; the other parts left out of the plain text (the rows of room
 * between blocks, a spacer) are part of the look and stay.
 */
function bodyOf(html: string): string {
    const document = new DOMParser().parseFromString(html, "text/html");
    document.querySelectorAll("[data-skip-in-text][style*=\"display:none\"]").forEach((element) => element.remove());
    return document.body.innerHTML;
}

/**
 * Preview of a mail with its editable slots (the ones the TEMPLATE marks with
 * `slot`). The mail lives in a shadow root, so its inline styles and the host
 * page's styles stay apart. It is rendered once per template and record (and
 * again when typing in a mapped form field pauses, the slot edits kept) and
 * then edited in place — re-rendering on every keystroke would throw the caret
 * out of the text being typed. A rendering that arrives after a slot was
 * edited is not shown: the mail is fetched again with the edit.
 */
export default function MailPreview(props: Props) {
    const { value, onChange, widget } = props;
    const configuration = (widget?.configuration ?? {}) as MailPreviewConfiguration;
    const api = useAppApi(configuration.appName ?? DEFAULT_APP);

    const hostRef = useRef<HTMLDivElement | null>(null);
    const overridesRef = useRef<Record<string, string>>(parseOverrides(value));
    const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    const [preview, setPreview] = useState<PreviewResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [edited, setEdited] = useState(Object.keys(overridesRef.current).length > 0);
    const [generation, setGeneration] = useState(0);
    /** Bumped when a slot was edited while a fetch was under way: the mail is fetched again with the edit, staying in view. */
    const [refresh, setRefresh] = useState(0);

    // The mapped fields as they are typed; the preview takes them once typing pauses.
    const fields = useFormAllFields();
    const liveKey = useMemo(() => JSON.stringify(formFieldValues(configuration.formFields, fields)), [configuration.formFields, fields]);
    const [settledKey, setSettledKey] = useState(liveKey);
    useEffect(() => {
        if (liveKey === settledKey) return;
        const timer = setTimeout(() => setSettledKey(liveKey), FORM_FIELDS_DELAY_MS);
        return () => clearTimeout(timer);
    }, [liveKey, settledKey]);

    // The record arrives as a fresh object with every form render; its content
    // decides whether the preview has to be fetched again.
    const baseKey = useMemo(
        () => JSON.stringify({ data: configuration.data ?? null, scopes: configuration.scopes ?? null, currentUser: configuration.currentUser ?? null }),
        [configuration.data, configuration.scopes, configuration.currentUser],
    );
    const dataKey = useMemo(() => {
        const base = JSON.parse(baseKey) as { data: unknown; scopes: unknown; currentUser: unknown };
        return JSON.stringify({ ...base, scopes: mergeAtPaths(base.scopes, JSON.parse(settledKey) as Record<string, unknown>) });
    }, [baseKey, settledKey]);
    const template = configuration.templateKey ?? configuration.template;
    const tenant = configuration.tenant;
    /** What the last fetch rendered apart from the form fields: a change there starts over, one of the fields only refreshes. */
    const renderedRef = useRef<string | null>(null);

    useEffect(() => {
        if (!template) {
            setError("No template configured for the preview");
            return;
        }
        let cancelled = false;
        setError(null);
        // Typing in the form keeps the mail in view until the new one arrives; anything else starts afresh.
        const source = JSON.stringify([template, tenant, baseKey, generation]);
        if (renderedRef.current !== source) setPreview(null);
        renderedRef.current = source;
        const { data, scopes, currentUser } = JSON.parse(dataKey) as { data: unknown; scopes: unknown; currentUser: unknown };
        const overrides = overridesRef.current;
        const sent = serializeOverrides(overrides);
        api.post<PreviewResponse>("/preview", {
            ...(configuration.templateKey ? { templateKey: configuration.templateKey } : { template }),
            tenant,
            data,
            scopes,
            currentUser,
            overrides,
        })
            .then((response) => {
                if (cancelled) return;
                // Typed into a slot meanwhile: this mail lacks it and would replace what is being typed.
                if (serializeOverrides(overridesRef.current) !== sent) {
                    setRefresh((current) => current + 1);
                    return;
                }
                if (typeof response.data?.html !== "string") {
                    setError("The preview could not be rendered");
                    return;
                }
                setPreview(response.data);
            })
            .catch((e: unknown) => {
                if (cancelled) return;
                const body = (e as { response?: { data?: unknown } })?.response?.data;
                const message = typeof body === "string" ? body
                    : (body && typeof body === "object" ? (body as { message?: unknown; error?: unknown }).message ?? (body as { error?: unknown }).error : undefined);
                setError(typeof message === "string" && message.length > 0 ? message : "The preview could not be rendered");
            });
        return () => { cancelled = true; };
    }, [api, template, tenant, baseKey, dataKey, generation, refresh, configuration.templateKey]);

    // Mail into the shadow root, and every edit of a slot into the value.
    useEffect(() => {
        const host = hostRef.current;
        if (!host || preview === null) return;
        const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
        root.innerHTML = `<style>:host { display: block; } [data-slot] { outline: 1px dashed #1976d2; outline-offset: 2px; }</style>${bodyOf(preview.html)}`;

        const onInput = (event: Event) => {
            const target = event.target instanceof Element ? event.target.closest("[data-slot]") : null;
            const key = target?.getAttribute("data-slot");
            if (!target || !key) return;
            // innerText keeps the line breaks an editor typed, and drops any
            // formatting a paste brought along — the mail takes text.
            overridesRef.current = { ...overridesRef.current, [key]: (target as HTMLElement).innerText };
            setEdited(true);
            clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => onChangeRef.current(serializeOverrides(overridesRef.current)), EDIT_DELAY_MS);
        };
        // A link in the preview leads nowhere: a click would take the herp tab away from the unsent reply.
        const onClick = (event: Event) => {
            if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
        };
        root.addEventListener("input", onInput);
        root.addEventListener("click", onClick);

        return () => {
            root.removeEventListener("input", onInput);
            root.removeEventListener("click", onClick);
            // A pending edit still reaches the value when the mail goes away.
            if (timerRef.current !== undefined) {
                clearTimeout(timerRef.current);
                timerRef.current = undefined;
                onChangeRef.current(serializeOverrides(overridesRef.current));
            }
        };
    }, [preview]);

    const reset = useCallback(() => {
        overridesRef.current = {};
        setEdited(false);
        onChangeRef.current(null);
        setGeneration((current) => current + 1);
    }, []);

    return (
        <Stack spacing={1}>
            {error && <Alert severity="error"><T>{error}</T></Alert>}
            {preview?.issues && preview.issues.length > 0 && (
                // One fixed sentence to translate; the findings go in untranslated.
                <Alert severity="warning">
                    <T replace={{ "%issues%": preview.issues.join("; ") }}>The template has issues: %issues%.</T>
                </Alert>
            )}
            {!error && preview === null && (
                <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress size={28} /></Box>
            )}
            {preview && (
                <Typography variant="subtitle2">
                    <T>Subject</T>: {preview.subject}
                </Typography>
            )}
            <Box ref={hostRef} sx={{ maxHeight: "70vh", overflow: "auto", display: preview === null ? "none" : "block", border: 1, borderColor: "divider", p: 2 }} />
            {edited && (
                <Box>
                    <Button size="small" onClick={reset}><T>Reset edited texts</T></Button>
                </Box>
            )}
        </Stack>
    );
}
