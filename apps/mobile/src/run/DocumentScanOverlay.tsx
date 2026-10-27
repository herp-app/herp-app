import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import type { IWorkflowTaskFileWire } from "herp-types";
import type { IWorkflowTaskDocumentScannerPresentation, IWorkflowTaskFileIntake, MobileTaskButton } from "herp-types/mobile";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLatest } from "../app/useLatest";
import { Button } from "../components/Button";
import { GlassButton } from "../components/GlassButton";
import { useLiquidGlass } from "../components/GlassSurface";
import { TaskButtonRows } from "../components/TaskButtons";
import { SessionEndedError, type ISessionClient } from "../session/sessionClient";
import { colors, font, radius, spacing } from "../theme/theme";
import {
    cameraCanSubmit,
    cameraErrorText,
    cameraSubmitBody,
    fileSizeText,
    isFileGone,
    isSandboxFile,
    pageCountText,
    scanFileName,
    scanUploadForm,
    taskFilePath,
    taskFilesOf,
    taskFilesPath,
    taskPath,
    taskSubmitPath,
} from "./cameraTask";
import { buildScanPdf } from "./scanPdf";
import { taskSubmitButton } from "./scannerTask";

/**
 * @file Native renderer of a Scan document task (presentation `documentScanner`), the counterpart
 * of `CameraOverlay`: a full-screen view over home with the task's title and description and
 * "Scan" — the system document scanner (react-native-document-scanner-plugin: VisionKit on iOS,
 * ML Kit on Android; edge detection, perspective correction, any number of pages). The scanned
 * pages become one PDF in memory (`buildScanPdf`: each page in the scan's proportions with A4's
 * long side, near-A4 pages exactly A4), uploaded as `scan-YYYYMMDD-HHMMSS.pdf`
 * (`POST /workflows/tasks/:id/files`); the scanner's page images are deleted afterwards, only
 * inside the app's own directories — except the first page, which stays as the tile's preview
 * until a rescan replaces it or the view closes. A tile shows the task's scan — the one uploaded
 * before (loaded with the task on open: a PDF symbol, its name and size) or the new one (its first
 * page, its page count and size) —
 * with a spinner while it uploads and tap-to-retry with the error inline when it failed (a too
 * large scan is refused by the server, its message shows). "Rescan" scans first; only once the new
 * PDF is built is the old one deleted on the server (`DELETE`, a file already gone counts as
 * deleted) and the new one uploaded, so a cancelled rescan keeps the old scan. The standard submit
 * button hands the scan over once it is uploaded and nothing is under way; the task's custom
 * buttons complete it without the scan; both through the normal submit endpoint, a spinner on the
 * pressed one, and the run then continues as after a page submit ("Continuing…"). "Open form"
 * hands over to the task's page; Cancel (and Android back) leaves the task open. Liquid Glass
 * controls on iOS 26+, the black theme elsewhere.
 */

export interface IDocumentScanOverlayProps {
    entryKey: string;
    taskHid: string;
    /** The task's hint; it has no options. */
    presentation: IWorkflowTaskDocumentScannerPresentation;
    intake: IWorkflowTaskFileIntake;
    title: string;
    description?: string;
    /** Submitted: waits under "Continuing…" for the next task or the outcome. */
    continuing: boolean;
    client: ISessionClient;
    onSubmitted(key: string, taskHid: string, button: string): void;
    onClose(key: string): void;
    onShowForm(key: string): void;
    /** The task's custom buttons (`taskCustomButtons`); each completes it without the scan. */
    buttons?: ReadonlyArray<MobileTaskButton>;
    /** The task's standard submit button (`taskSubmitButton`): it hands the scan over. */
    submit?: MobileTaskButton;
}

/** A scan made on this phone: its PDF in memory. */
interface IScanPdf {
    bytes: Uint8Array;
    /** Name of the upload. */
    name: string;
    pages: number;
    /** File URI of the first page image, shown as the tile's preview. */
    preview?: string;
}

/** The task's scan. `replaces`: the PDF on the server a new scan replaces, until it is deleted. */
type ScanDoc =
    | { kind: "none" }
    | {
        kind: "uploaded";
        file: IWorkflowTaskFileWire;
        /** Unknown for a scan uploaded before the view opened. */
        pages?: number;
        /** First page image of a scan made here; none for a scan uploaded before the view opened. */
        preview?: string;
    }
    | { kind: "uploading"; pdf: IScanPdf; replaces?: IWorkflowTaskFileWire }
    | { kind: "failed"; pdf: IScanPdf; replaces?: IWorkflowTaskFileWire; error: string };

/** The scanner is open, or the PDF of its pages is being built. */
type ScanStep = "scanning" | "building";

type LoadState = { kind: "loading" } | { kind: "ready" } | { kind: "failed"; message: string };

const NO_BUTTONS: ReadonlyArray<MobileTaskButton> = [];
const DEFAULT_SUBMIT = taskSubmitButton(undefined);
const LOADING: LoadState = { kind: "loading" };
const READY: LoadState = { kind: "ready" };
const NO_SCAN: ScanDoc = { kind: "none" };

/** JPEG quality of a scanned page (iOS; ML Kit on Android keeps its own). */
const PAGE_JPEG_QUALITY = 80;

/**
 * Opens the system document scanner: the page images' file URIs, undefined when the user
 * cancelled. Loaded on use: a build without the native module fails here, inline, not at app start.
 */
async function openScanner(): Promise<string[] | undefined> {
    const { default: DocumentScanner, ResponseType, ScanDocumentResponseStatus } = await import("react-native-document-scanner-plugin");
    const result = await DocumentScanner.scanDocument({ croppedImageQuality: PAGE_JPEG_QUALITY, responseType: ResponseType.ImageFilePath });
    const pages = result.status === ScanDocumentResponseStatus.Success ? result.scannedImages ?? [] : [];
    return pages.length > 0 ? pages : undefined;
}

/** One PDF of the scanned page images, in page order. */
async function pagesToPdf(pageUris: ReadonlyArray<string>): Promise<Uint8Array> {
    const pages: Uint8Array[] = [];
    for (const uri of pageUris) pages.push(await new File(uri).bytes());
    return buildScanPdf(pages);
}

/** Deletes a page image of the scanner; only files inside the app's cache or documents (iOS writes them to Documents). */
function deletePageImage(uri: string): void {
    if (!isSandboxFile(uri, [Paths.cache.uri, Paths.document.uri])) return;
    try {
        const file = new File(uri);
        if (file.exists) file.delete();
    } catch {
        // Already gone: the system may clean its cache at any time.
    }
}

/** The line under the tile: a scan made here by its pages, one uploaded before by its name; both with the size. */
function scanCaption(doc: ScanDoc): string | undefined {
    switch (doc.kind) {
        case "none":
            return undefined;
        case "uploaded":
            return `${doc.pages !== undefined ? pageCountText(doc.pages) : doc.file.filename} · ${fileSizeText(doc.file.size)}`;
        case "uploading":
        case "failed":
            return `${pageCountText(doc.pdf.pages)} · ${fileSizeText(doc.pdf.bytes.length)}`;
    }
}

export function DocumentScanOverlay({
    entryKey,
    taskHid,
    intake,
    title,
    description,
    continuing,
    client,
    onSubmitted,
    onClose,
    onShowForm,
    buttons = NO_BUTTONS,
    submit = DEFAULT_SUBMIT,
}: IDocumentScanOverlayProps) {
    const glass = useLiquidGlass();
    const insets = useSafeAreaInsets();
    const [load, setLoad] = useState<LoadState>(LOADING);
    const [doc, setDoc] = useState<ScanDoc>(NO_SCAN);
    const [step, setStep] = useState<ScanStep | undefined>(undefined);
    /** The button whose submit is under way. */
    const [sending, setSending] = useState<string | undefined>(undefined);
    /** Inline status: the scanner could not open or its pages not be read, a refused submit. */
    const [notice, setNotice] = useState<string | undefined>(undefined);
    const mounted = useRef(true);
    /** A scan or an upload is under way; a second tap of the same frame sees it before the state does. */
    const working = useRef(false);
    /** The first page image kept as the preview; deleted when a new scan replaces it or the view closes. */
    const preview = useRef<string | undefined>(undefined);
    const latest = useLatest({ entryKey, taskHid, client, doc, onSubmitted, onClose, onShowForm });

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            if (preview.current) deletePageImage(preview.current);
            preview.current = undefined;
        };
    }, []);

    /** Keeps a new preview and deletes the one it replaces. */
    const keepPreview = useCallback((uri: string) => {
        if (preview.current && preview.current !== uri) deletePageImage(preview.current);
        preview.current = uri;
    }, []);

    /**
     * Uploads a scan, after deleting the server's PDF it replaces. Runs on after an unmount: the
     * scan still reaches the open task.
     */
    const upload = useCallback(async (pdf: IScanPdf, replaces: IWorkflowTaskFileWire | undefined): Promise<void> => {
        const { client: apiClient, taskHid: forTask } = latest.current;
        setDoc({ kind: "uploading", pdf, ...(replaces ? { replaces } : {}) });
        let previous = replaces;
        try {
            if (previous) {
                await apiClient.apiJson<unknown>(taskFilePath(forTask, previous.file), { method: "DELETE" }).catch((error: unknown) => {
                    // Removed elsewhere meanwhile: nothing left to replace.
                    if (!isFileGone(error)) throw error;
                });
                previous = undefined;
            }
            const file = await apiClient.apiJson<IWorkflowTaskFileWire | undefined>(taskFilesPath(forTask), {
                method: "POST",
                form: scanUploadForm(pdf.bytes, pdf.name),
            });
            if (typeof file?.file !== "string") throw new Error("Unexpected upload answer");
            setDoc({ kind: "uploaded", file, pages: pdf.pages, ...(pdf.preview ? { preview: pdf.preview } : {}) });
        } catch (error) {
            if (error instanceof SessionEndedError) return;
            const fallback = previous ? "The previous scan could not be removed" : "The scan could not be uploaded";
            setDoc({ kind: "failed", pdf, ...(previous ? { replaces: previous } : {}), error: cameraErrorText(error, fallback) });
        }
    }, [latest]);

    const loadTask = useCallback(() => {
        const { client: apiClient, taskHid: forTask } = latest.current;
        apiClient.apiJson<unknown>(taskPath(forTask)).then((task) => {
            if (!mounted.current) return;
            // The task takes one file: its newest is the scan.
            const file = taskFilesOf(task).at(-1);
            if (file) setDoc((current) => (current.kind === "none" ? { kind: "uploaded", file } : current));
            setLoad(READY);
        }, (error: unknown) => {
            if (!mounted.current || error instanceof SessionEndedError) return;
            setLoad({ kind: "failed", message: cameraErrorText(error, "The task could not be loaded") });
        });
    }, [latest]);

    useEffect(() => {
        loadTask();
    }, [loadTask]);

    const reload = useCallback(() => {
        setLoad(LOADING);
        loadTask();
    }, [loadTask]);

    /** Scans, builds the PDF and uploads it in place of the current scan; a cancelled scan changes nothing. */
    const scanAndUpload = useCallback(async (): Promise<void> => {
        let pageUris: string[] | undefined;
        try {
            pageUris = await openScanner();
        } catch {
            if (mounted.current) setNotice("The document scanner could not be opened");
        }
        if (!pageUris) {
            if (mounted.current) setStep(undefined);
            return;
        }
        const at = new Date();
        if (mounted.current) setStep("building");
        let pdf: IScanPdf | undefined;
        try {
            pdf = { bytes: await pagesToPdf(pageUris), name: scanFileName(at), pages: pageUris.length, preview: pageUris[0] };
        } catch {
            if (mounted.current) setNotice("The scan could not be read");
        } finally {
            // The first page stays as the preview of a built PDF; every other page image goes.
            for (const uri of pageUris) {
                if (!pdf || uri !== pdf.preview) deletePageImage(uri);
            }
            if (mounted.current) setStep(undefined);
        }
        if (!pdf) return;
        if (pdf.preview) keepPreview(pdf.preview);
        const current = latest.current.doc;
        const replaces = current.kind === "uploaded" ? current.file : current.kind === "none" ? undefined : current.replaces;
        await upload(pdf, replaces);
    }, [keepPreview, latest, upload]);

    const scan = useCallback(() => {
        if (working.current) return;
        working.current = true;
        setNotice(undefined);
        setStep("scanning");
        scanAndUpload().finally(() => {
            working.current = false;
        });
    }, [scanAndUpload]);

    const retryUpload = useCallback(() => {
        const current = latest.current.doc;
        if (working.current || current.kind !== "failed") return;
        working.current = true;
        upload(current.pdf, current.replaces).finally(() => {
            working.current = false;
        });
    }, [latest, upload]);

    const send = useCallback((button: string) => {
        const { client: apiClient, taskHid: forTask } = latest.current;
        setSending(button);
        setNotice(undefined);
        apiClient.apiJson<unknown>(taskSubmitPath(forTask), { method: "POST", body: cameraSubmitBody(button) }).then(() => {
            if (!mounted.current) return;
            // The run takes over: "Continuing…", the next task or the outcome.
            latest.current.onSubmitted(latest.current.entryKey, forTask, button);
        }, (error: unknown) => {
            if (!mounted.current || error instanceof SessionEndedError) return;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
            setSending(undefined);
            setNotice(cameraErrorText(error, "The task could not be sent"));
        });
    }, [latest]);

    const cancel = useCallback(() => latest.current.onClose(latest.current.entryKey), [latest]);
    const showForm = useCallback(() => latest.current.onShowForm(latest.current.entryKey), [latest]);

    const submitButtons = useMemo(() => [submit], [submit]);
    const ready = load.kind === "ready";
    const busy = sending !== undefined || continuing;
    const inFlight = step !== undefined || doc.kind === "uploading";
    const canSubmit = ready && cameraCanSubmit(intake, doc.kind === "uploaded" ? 1 : 0, inFlight);
    const caption = scanCaption(doc);

    return (
        <View style={styles.root}>
            <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
                <GlassButton glass={glass} label="Cancel" onPress={cancel} plain={PLAIN_CANCEL} />
            </View>

            <View style={styles.body}>
                <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{title}</Text>
                {description ? <Text style={styles.description} numberOfLines={3}>{description}</Text> : null}
                {load.kind === "loading" && <ActivityIndicator color={colors.text} style={styles.loading} />}
                {load.kind === "failed" && (
                    <View style={styles.failure}>
                        <Text style={styles.failureText}>{load.message}</Text>
                        <Button label="Retry" onPress={reload} style={styles.wide} />
                    </View>
                )}
                {ready && (doc.kind === "none"
                    ? (
                        <View style={styles.tile}>
                            <MaterialIcons name="document-scanner" size={40} color={colors.textTertiary} />
                        </View>
                    )
                    : <ScanTile doc={doc} locked={busy} onRetry={retryUpload} />)}
                {ready && caption !== undefined && <Text style={styles.caption} numberOfLines={1} ellipsizeMode="middle">{caption}</Text>}
                {doc.kind === "failed" && <Text style={styles.failureText}>{doc.error}</Text>}
                {notice !== undefined && <Text style={styles.failureText}>{notice}</Text>}
                <Button
                    label={doc.kind === "none" ? "Scan" : "Rescan"}
                    variant={doc.kind === "none" ? "primary" : "secondary"}
                    onPress={scan}
                    disabled={!ready || inFlight || busy}
                    busy={step !== undefined}
                    style={styles.wide}
                />
            </View>

            <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.lg }]}>
                {buttons.length > 0 && (
                    <TaskButtonRows
                        glass={glass}
                        buttons={buttons}
                        busy={busy}
                        {...(sending !== undefined ? { pressed: sending } : {})}
                        onPress={send}
                    />
                )}
                <TaskButtonRows
                    glass={glass}
                    buttons={submitButtons}
                    busy={busy || !canSubmit}
                    {...(sending !== undefined ? { pressed: sending } : {})}
                    onPress={send}
                />
                {!busy && <GlassButton glass={glass} label="Open form" onPress={showForm} plain={PLAIN_SHOW_FORM} style={styles.showForm} />}
            </View>

            {continuing && (
                <View style={styles.continuing}>
                    <ActivityIndicator color={colors.text} size="large" />
                    <Text style={styles.statusText}>Continuing…</Text>
                </View>
            )}
        </View>
    );
}

interface IScanTileProps {
    doc: Exclude<ScanDoc, { kind: "none" }>;
    /** A submit is under way: nothing is retried. */
    locked: boolean;
    onRetry: () => void;
}

/** The task's scan as a tile: its first page (a PDF symbol without one), a spinner while it
 *  uploads, retry when it failed. */
function ScanTile({ doc, locked, onRetry }: IScanTileProps) {
    const failed = doc.kind === "failed";
    const previewUri = doc.kind === "uploaded" ? doc.preview : doc.pdf.preview;
    return (
        <View style={[styles.tile, failed && styles.tileFailed]} accessibilityLabel="Scanned document">
            {previewUri
                ? <Image source={{ uri: previewUri }} style={styles.preview} resizeMode="contain" accessibilityIgnoresInvertColors />
                : <MaterialIcons name="picture-as-pdf" size={40} color={colors.text} />}
            {doc.kind === "uploading" && (
                <View style={[StyleSheet.absoluteFill, styles.tileCover]}>
                    <ActivityIndicator color={colors.text} />
                </View>
            )}
            {failed && (
                <Pressable
                    onPress={onRetry}
                    disabled={locked}
                    accessibilityRole="button"
                    accessibilityLabel="Retry upload"
                    style={({ pressed }) => [StyleSheet.absoluteFill, styles.tileCover, pressed && styles.pressed]}
                >
                    <MaterialIcons name="refresh" size={28} color={colors.text} />
                </Pressable>
            )}
        </View>
    );
}

/** An A4-proportioned tile, large enough to recognise the first page. */
const TILE_WIDTH = 120;
const TILE_HEIGHT = 170;

const styles = StyleSheet.create({
    root: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.background,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: spacing.lg,
    },
    body: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.lg,
        paddingHorizontal: spacing.xl,
    },
    title: {
        color: colors.text,
        fontSize: font.title,
        fontWeight: "600",
        textAlign: "center",
    },
    description: {
        color: colors.textSecondary,
        fontSize: font.body,
        textAlign: "center",
    },
    loading: {
        height: TILE_HEIGHT,
    },
    tile: {
        width: TILE_WIDTH,
        height: TILE_HEIGHT,
        borderRadius: radius.md,
        overflow: "hidden",
        backgroundColor: colors.surface,
        alignItems: "center",
        justifyContent: "center",
    },
    preview: {
        ...StyleSheet.absoluteFill,
    },
    tileCover: {
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.backdrop,
    },
    tileFailed: {
        borderWidth: 2,
        borderColor: colors.error,
    },
    caption: {
        color: colors.textSecondary,
        fontSize: font.footnote,
    },
    failure: {
        alignSelf: "stretch",
        alignItems: "center",
        gap: spacing.sm,
    },
    failureText: {
        color: colors.error,
        fontSize: font.body,
        textAlign: "center",
    },
    wide: {
        alignSelf: "stretch",
    },
    footer: {
        alignItems: "stretch",
        gap: spacing.sm,
        paddingHorizontal: spacing.xl,
        minHeight: 48,
    },
    showForm: {
        alignSelf: "center",
    },
    statusText: {
        color: colors.textSecondary,
        fontSize: font.body,
    },
    continuing: {
        ...StyleSheet.absoluteFill,
        backgroundColor: colors.background,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.lg,
    },
    pressed: {
        opacity: 0.5,
    },
    plainCancel: {
        minHeight: 44,
        justifyContent: "center",
    },
    plainCancelText: {
        color: colors.primary,
        fontSize: font.headline,
    },
    plainShowForm: {
        alignSelf: "stretch",
        minHeight: 48,
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surfaceRaised,
    },
    plainShowFormText: {
        color: colors.text,
        fontSize: font.headline,
        fontWeight: "600",
    },
});

/** The controls without glass (Android, older iOS, Reduce Transparency): the black theme. */
const PLAIN_CANCEL = { hitSlop: 8, style: styles.plainCancel, pressedStyle: styles.pressed, textStyle: styles.plainCancelText };
const PLAIN_SHOW_FORM = { style: styles.plainShowForm, pressedStyle: styles.pressed, textStyle: styles.plainShowFormText };
