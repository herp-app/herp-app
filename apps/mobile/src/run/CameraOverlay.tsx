import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { ImageManipulator, SaveFormat, type ImageRef } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import type { IWorkflowTaskFileWire } from "herp-types";
import { TENANT_HEADER, type IWorkflowTaskCameraPresentation, type IWorkflowTaskFileIntake, type MobileTaskButton } from "herp-types/mobile";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ImageURISource } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cameraSettingsHint } from "../app/permissionHints";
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
    isCacheFile,
    photoFileName,
    photoResize,
    photoUploadForm,
    photosRemaining,
    taskFilePath,
    taskFilesOf,
    taskFilesPath,
    taskPath,
    taskSubmitPath,
} from "./cameraTask";
import { taskSubmitButton } from "./scannerTask";

/**
 * @file Native renderer of a Capture photo task (presentation `camera`), the counterpart of
 * `ScannerOverlay`: a full-screen view over home with the task's title and description, "Take
 * photo" (the system camera, expo-image-picker) and — when the task allows it — "Choose from
 * library" (several at once, up to the photos still allowed). Every photo becomes a JPEG with its
 * long edge scaled to `maxLongEdge` (expo-image-manipulator, HEIC included) and is uploaded at once
 * (`POST /workflows/tasks/:id/files`, one after another); its temp copies on the phone are deleted
 * after the upload. A strip of thumbnails shows the task's photos — the ones uploaded before
 * (loaded with the task on open) and the new ones — each with a spinner while under way, remove
 * (`DELETE`), and a failed one marked with tap-to-retry and its error inline. The standard submit
 * button hands the photos over once no upload runs and at least `minFiles` are uploaded; the task's
 * custom buttons complete it without photos; both through the normal submit endpoint, a spinner on
 * the pressed one, and the run then continues as after a page submit ("Continuing…"). Server
 * refusals show inline. "Open form" hands over to the task's page; Cancel (and Android back)
 * leaves the task open. On Android a photo taken while the system had closed the app is picked up
 * (`getPendingResultAsync`) once the task loaded. Liquid Glass controls on iOS 26+, the black
 * theme elsewhere.
 */

export interface ICameraOverlayProps {
    entryKey: string;
    taskHid: string;
    presentation: IWorkflowTaskCameraPresentation;
    intake: IWorkflowTaskFileIntake;
    title: string;
    description?: string;
    /** Submitted: waits under "Continuing…" for the next task or the outcome. */
    continuing: boolean;
    client: ISessionClient;
    onSubmitted(key: string, taskHid: string, button: string): void;
    onClose(key: string): void;
    onShowForm(key: string): void;
    /** The task's custom buttons (`taskCustomButtons`); each completes it without photos. */
    buttons?: ReadonlyArray<MobileTaskButton>;
    /** The task's standard submit button (`taskSubmitButton`): it hands the photos over. */
    submit?: MobileTaskButton;
}

type PhotoPhase = "preparing" | "uploading" | "uploaded" | "failed" | "removing";

/** One photo of the strip. */
interface IPhoto {
    key: string;
    phase: PhotoPhase;
    /** Name of the upload. */
    name: string;
    /** The picker's copy on this phone, until its JPEG is made. */
    sourceUri?: string;
    /** The JPEG this phone uploads; it stays the thumbnail's first layer after the upload deleted it. */
    jpegUri?: string;
    /** The file on the server. */
    file?: IWorkflowTaskFileWire;
    /** Why the last attempt failed. */
    error?: string;
}

type LoadState = { kind: "loading" } | { kind: "ready" } | { kind: "failed"; message: string };

const NO_BUTTONS: ReadonlyArray<MobileTaskButton> = [];
const DEFAULT_SUBMIT = taskSubmitButton(undefined);
const LOADING: LoadState = { kind: "loading" };
const READY: LoadState = { kind: "ready" };

/** JPEG quality of an uploaded photo. */
const JPEG_COMPRESS = 0.85;
/** The picker hands over the original; the phone converts and scales it itself. */
const CAMERA_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, exif: false };
const LIBRARY_OPTIONS: ImagePicker.ImagePickerOptions = { ...CAMERA_OPTIONS, allowsMultipleSelection: true, orderedSelection: true };

const CAMERA_NEEDED = "herp needs the camera to take photos.";
const CAMERA_OFF = "Camera access is off.";

function uploadedPhoto(file: IWorkflowTaskFileWire): IPhoto {
    return { key: file.file, phase: "uploaded", name: file.filename, file };
}

function isUnderWay(photo: IPhoto): boolean {
    return photo.phase === "preparing" || photo.phase === "uploading" || photo.phase === "removing";
}

/** Deletes a temp copy this phone made for an upload; only files inside the app's cache. */
function deleteCacheFile(uri: string | undefined): void {
    if (uri === undefined || !isCacheFile(uri, Paths.cache.uri)) return;
    try {
        const file = new File(uri);
        if (file.exists) file.delete();
    } catch {
        // Already gone: the system may clean its cache at any time.
    }
}

/** The photo as a JPEG in the cache, its long edge at most `maxLongEdge` (HEIC and every other format the system reads). */
async function toJpeg(uri: string, maxLongEdge: number): Promise<string> {
    const loading = ImageManipulator.manipulate(uri);
    const original = await loading.renderAsync();
    const resize = photoResize(original.width, original.height, maxLongEdge);
    const scaling = resize ? ImageManipulator.manipulate(original).resize(resize) : undefined;
    let scaled: ImageRef | undefined;
    try {
        scaled = scaling ? await scaling.renderAsync() : undefined;
        const saved = await (scaled ?? original).saveAsync({ format: SaveFormat.JPEG, compress: JPEG_COMPRESS });
        return saved.uri;
    } finally {
        // Full-size bitmaps: freed now rather than whenever the garbage collector runs.
        scaled?.release();
        scaling?.release();
        original.release();
        loading.release();
    }
}

export function CameraOverlay({
    entryKey,
    taskHid,
    presentation,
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
}: ICameraOverlayProps) {
    const glass = useLiquidGlass();
    const insets = useSafeAreaInsets();
    const [load, setLoad] = useState<LoadState>(LOADING);
    const [photos, setPhotos] = useState<IPhoto[]>([]);
    /** The system camera or library is open. */
    const [picking, setPicking] = useState<"camera" | "library" | undefined>(undefined);
    /** The button whose submit is under way. */
    const [sending, setSending] = useState<string | undefined>(undefined);
    /** Inline status: a permission, a refused submit or remove. */
    const [notice, setNotice] = useState<string | undefined>(undefined);
    const mounted = useRef(true);
    const sequence = useRef(0);
    /** Photos are prepared and uploaded one after another: one full-size bitmap at a time. */
    const queue = useRef<Promise<void>>(Promise.resolve());
    const latest = useLatest({ entryKey, taskHid, presentation, intake, client, photos, onSubmitted, onClose, onShowForm });

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            // A failed photo never reaches the task: its temp copies go with the view.
            for (const photo of latest.current.photos) {
                if (photo.phase !== "failed") continue;
                deleteCacheFile(photo.sourceUri);
                deleteCacheFile(photo.jpegUri);
            }
        };
    }, [latest]);

    const patchPhoto = useCallback((key: string, change: Partial<IPhoto>) => {
        setPhotos((current) => current.map((photo) => (photo.key === key ? { ...photo, ...change } : photo)));
    }, []);

    /** Makes the JPEG (unless there is one) and uploads it. Runs on after an unmount: the photo still reaches the open task. */
    const processPhoto = useCallback(async (photo: IPhoto): Promise<void> => {
        const { client: apiClient, taskHid: forTask, presentation: current } = latest.current;
        let jpegUri = photo.jpegUri;
        if (jpegUri === undefined) {
            if (photo.sourceUri === undefined) return;
            try {
                jpegUri = await toJpeg(photo.sourceUri, current.options.maxLongEdge);
            } catch {
                patchPhoto(photo.key, { phase: "failed", error: "The photo could not be read" });
                return;
            }
            deleteCacheFile(photo.sourceUri);
            patchPhoto(photo.key, { phase: "uploading", jpegUri });
        }
        try {
            const file = await apiClient.apiJson<IWorkflowTaskFileWire | undefined>(taskFilesPath(forTask), {
                method: "POST",
                form: photoUploadForm(new File(jpegUri), photo.name),
            });
            if (typeof file?.file !== "string") throw new Error("Unexpected upload answer");
            deleteCacheFile(jpegUri);
            patchPhoto(photo.key, { phase: "uploaded", file, error: undefined });
        } catch (error) {
            if (error instanceof SessionEndedError) return;
            patchPhoto(photo.key, { phase: "failed", error: cameraErrorText(error, "The photo could not be uploaded") });
        }
    }, [latest, patchPhoto]);

    const enqueue = useCallback((photo: IPhoto) => {
        queue.current = queue.current.then(() => processPhoto(photo)).catch(() => undefined);
    }, [processPhoto]);

    const addAssets = useCallback((assets: ReadonlyArray<ImagePicker.ImagePickerAsset>) => {
        const at = new Date();
        const added = assets
            .filter((asset) => asset.type !== "video" && asset.type !== "pairedVideo")
            .map((asset): IPhoto => {
                sequence.current += 1;
                return { key: `local-${sequence.current}`, phase: "preparing", name: photoFileName(asset.fileName, at), sourceUri: asset.uri };
            });
        if (added.length === 0) return;
        setPhotos((current) => [...current, ...added]);
        for (const photo of added) enqueue(photo);
    }, [enqueue]);

    /** Android: a photo taken while the system had closed the app waits in the picker. */
    const recoverPendingPhoto = useCallback(() => {
        if (Platform.OS !== "android") return;
        ImagePicker.getPendingResultAsync().then((result) => {
            if (!mounted.current || !result || !("assets" in result) || result.canceled) return;
            addAssets(result.assets);
        }, () => undefined);
    }, [addAssets]);

    const loadTask = useCallback(() => {
        const { client: apiClient, taskHid: forTask } = latest.current;
        apiClient.apiJson<unknown>(taskPath(forTask)).then((task) => {
            if (!mounted.current) return;
            const files = taskFilesOf(task);
            // Uploads that finished meanwhile are in the list already.
            setPhotos((current) => [
                ...files.filter((file) => !current.some((photo) => photo.file?.file === file.file)).map(uploadedPhoto),
                ...current,
            ]);
            setLoad(READY);
            recoverPendingPhoto();
        }, (error: unknown) => {
            if (!mounted.current || error instanceof SessionEndedError) return;
            setLoad({ kind: "failed", message: cameraErrorText(error, "The task could not be loaded") });
        });
    }, [latest, recoverPendingPhoto]);

    useEffect(() => {
        loadTask();
    }, [loadTask]);

    const reload = useCallback(() => {
        setLoad(LOADING);
        loadTask();
    }, [loadTask]);

    const takePhoto = useCallback(() => {
        setNotice(undefined);
        setPicking("camera");
        void (async () => {
            try {
                const permission = await ImagePicker.requestCameraPermissionsAsync();
                if (!permission.granted) {
                    if (mounted.current) setNotice(permission.canAskAgain ? CAMERA_NEEDED : `${CAMERA_OFF} ${cameraSettingsHint(Platform.OS)}`);
                    return;
                }
                const result = await ImagePicker.launchCameraAsync(CAMERA_OPTIONS);
                if (!result.canceled) addAssets(result.assets);
            } catch {
                if (mounted.current) setNotice("The camera could not be opened");
            } finally {
                if (mounted.current) setPicking(undefined);
            }
        })();
    }, [addAssets]);

    const chooseFromLibrary = useCallback(() => {
        const limit = photosRemaining(latest.current.intake, latest.current.photos.length);
        if (limit <= 0) return;
        setNotice(undefined);
        setPicking("library");
        ImagePicker.launchImageLibraryAsync({ ...LIBRARY_OPTIONS, selectionLimit: limit }).then((result) => {
            if (!result.canceled) addAssets(result.assets);
        }, () => {
            if (mounted.current) setNotice("The photo library could not be opened");
        }).finally(() => {
            if (mounted.current) setPicking(undefined);
        });
    }, [addAssets, latest]);

    const retryPhoto = useCallback((key: string) => {
        const photo = latest.current.photos.find((candidate) => candidate.key === key);
        if (!photo || photo.phase !== "failed") return;
        patchPhoto(key, { phase: photo.jpegUri ? "uploading" : "preparing", error: undefined });
        enqueue(photo);
    }, [enqueue, latest, patchPhoto]);

    const removePhoto = useCallback((key: string) => {
        const photo = latest.current.photos.find((candidate) => candidate.key === key);
        if (!photo || (photo.phase !== "uploaded" && photo.phase !== "failed")) return;
        setNotice(undefined);
        const file = photo.file;
        if (!file) {
            // Never reached the server: only the copies on this phone go.
            deleteCacheFile(photo.sourceUri);
            deleteCacheFile(photo.jpegUri);
            setPhotos((current) => current.filter((candidate) => candidate.key !== key));
            return;
        }
        patchPhoto(key, { phase: "removing" });
        const { client: apiClient, taskHid: forTask } = latest.current;
        apiClient.apiJson<unknown>(taskFilePath(forTask, file.file), { method: "DELETE" }).then(() => {
            setPhotos((current) => current.filter((candidate) => candidate.key !== key));
        }, (error: unknown) => {
            if (error instanceof SessionEndedError) return;
            patchPhoto(key, { phase: "uploaded" });
            if (mounted.current) setNotice(cameraErrorText(error, "The photo could not be removed"));
        });
    }, [latest, patchPhoto]);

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
    const uploaded = photos.filter((photo) => photo.phase === "uploaded").length;
    const underWay = photos.some(isUnderWay);
    const canSubmit = ready && cameraCanSubmit(intake, uploaded, underWay);
    const captureDisabled = !ready || picking !== undefined || busy || photosRemaining(intake, photos.length) === 0;
    const failed = photos.filter((photo) => photo.phase === "failed");
    const failure = failed[failed.length - 1]?.error;
    const count = intake.minFiles > 0 ? `${uploaded} / ${intake.maxFiles} · at least ${intake.minFiles}` : `${uploaded} / ${intake.maxFiles}`;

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
                {ready && (photos.length > 0
                    ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.strip}>
                            {photos.map((photo) => (
                                <PhotoTile
                                    key={photo.key}
                                    photo={photo}
                                    client={client}
                                    taskHid={taskHid}
                                    locked={busy}
                                    onRetry={retryPhoto}
                                    onRemove={removePhoto}
                                />
                            ))}
                        </ScrollView>
                    )
                    : (
                        <View style={styles.empty}>
                            <MaterialIcons name="photo-camera" size={40} color={colors.textTertiary} />
                        </View>
                    ))}
                {ready && <Text style={styles.count}>{count}</Text>}
                {failure !== undefined && <Text style={styles.failureText}>{failure}</Text>}
                {notice !== undefined && <Text style={styles.failureText}>{notice}</Text>}
                <Button label="Take photo" onPress={takePhoto} disabled={captureDisabled} busy={picking === "camera"} style={styles.wide} />
                {presentation.options.allowGallery && (
                    <Button
                        label="Choose from library"
                        variant="secondary"
                        onPress={chooseFromLibrary}
                        disabled={captureDisabled}
                        busy={picking === "library"}
                        style={styles.wide}
                    />
                )}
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

interface IPhotoTileProps {
    photo: IPhoto;
    client: ISessionClient;
    taskHid: string;
    /** A submit is under way: nothing is removed. */
    locked: boolean;
    onRetry: (key: string) => void;
    onRemove: (key: string) => void;
}

/** One thumbnail: the local photo, the uploaded file over it, a spinner while under way, retry when failed, remove. */
function PhotoTile({ photo, client, taskHid, locked, onRetry, onRemove }: IPhotoTileProps) {
    const { key } = photo;
    const localUri = photo.jpegUri ?? photo.sourceUri;
    const localSource = useMemo(() => (localUri ? { uri: localUri } : undefined), [localUri]);
    const retry = useCallback(() => onRetry(key), [key, onRetry]);
    const remove = useCallback(() => onRemove(key), [key, onRemove]);
    const underWay = isUnderWay(photo);

    return (
        <View style={styles.tile}>
            {localSource && <Image source={localSource} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" />}
            {photo.file && <TaskFileImage client={client} taskHid={taskHid} fileId={photo.file.file} />}
            {underWay && (
                <View style={[StyleSheet.absoluteFill, styles.tileCover]}>
                    <ActivityIndicator color={colors.text} />
                </View>
            )}
            {photo.phase === "failed" && (
                <Pressable
                    onPress={retry}
                    accessibilityRole="button"
                    accessibilityLabel="Retry upload"
                    style={({ pressed }) => [StyleSheet.absoluteFill, styles.tileCover, styles.tileFailed, pressed && styles.pressed]}
                >
                    <MaterialIcons name="refresh" size={28} color={colors.text} />
                </Pressable>
            )}
            {!underWay && !locked && (
                <Pressable
                    onPress={remove}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
                >
                    <MaterialIcons name="close" size={16} color={colors.text} />
                </Pressable>
            )}
        </View>
    );
}

/** An uploaded file of the task (`GET /workflows/tasks/:id/files/:file`), loaded with a Bearer header. */
function TaskFileImage({ client, taskHid, fileId }: { client: ISessionClient; taskHid: string; fileId: string }) {
    const [source, setSource] = useState<ImageURISource | undefined>(undefined);
    useEffect(() => {
        let active = true;
        client.getAccessToken().then((grant) => {
            const apiBase = client.getEndpoints()?.apiBase;
            if (!active || !apiBase) return;
            const headers: Record<string, string> = { Authorization: `Bearer ${grant.token}` };
            const tenant = client.getSession()?.tenant;
            if (tenant) headers[TENANT_HEADER] = tenant;
            setSource({ uri: `${apiBase}${taskFilePath(taskHid, fileId)}`, headers });
        }, () => undefined);
        return () => {
            active = false;
        };
    }, [client, fileId, taskHid]);
    if (!source) return null;
    return <Image source={source} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" accessibilityIgnoresInvertColors />;
}

const TILE_SIZE = 88;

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
        height: TILE_SIZE,
    },
    stripScroll: {
        alignSelf: "stretch",
        flexGrow: 0,
    },
    /** Centred while the photos fit, scrolling once they do not. */
    strip: {
        flexGrow: 1,
        justifyContent: "center",
        minHeight: TILE_SIZE,
        gap: spacing.sm,
        alignItems: "center",
    },
    empty: {
        width: TILE_SIZE,
        height: TILE_SIZE,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        alignItems: "center",
        justifyContent: "center",
    },
    tile: {
        width: TILE_SIZE,
        height: TILE_SIZE,
        borderRadius: radius.md,
        overflow: "hidden",
        backgroundColor: colors.surface,
    },
    tileCover: {
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.backdrop,
    },
    tileFailed: {
        borderWidth: 2,
        borderColor: colors.error,
        borderRadius: radius.md,
    },
    remove: {
        position: "absolute",
        top: spacing.xs,
        right: spacing.xs,
        width: 24,
        height: 24,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.backdrop,
    },
    count: {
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
