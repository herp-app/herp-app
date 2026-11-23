import type { IWorkflowTaskFileIntake, IWorkflowTaskFileWire } from "herp-types";
import { LinearProgress } from "herp-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Box, FormHelperText, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import AddAPhotoOutlinedIcon from "@mui/icons-material/AddAPhotoOutlined";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import T, { useT } from "../translation/Translation";
import UploadTile from "../assets/UploadTile";
import { extensionOf, fileTypeColor, tileSizePx, uploadErrorMessage } from "../assets/assetUtils";
import { removeWorkflowTaskFile, uploadWorkflowTaskFile, workflowTaskFileUrl } from "./workflowTasksApi";

/**
 * @file The file area of a workflow task that takes files (Capture photo node), shown by the
 * desktop task dialog and the mobile task page: the uploaded files as previews with removal, and
 * an upload tile (click, drop, or the phone camera through `capture`) limited to the task's file
 * intake. The files are no form values — they park at the task on the server — so this is a task
 * body like the display of a `display` task, not a form field.
 */

/** One upload in flight, keyed locally (two picked files may share a name). */
interface IActiveUpload {
    id: number;
    name: string;
    percent: number;
}

type Props = {
    taskHid: string;
    intake: IWorkflowTaskFileIntake;
    /** The task's files as the server lists them, oldest first. */
    files: IWorkflowTaskFileWire[];
    /** A file was uploaded or removed: the host refreshes the task's file list. */
    onChanged: () => void;
    /** Whether an upload is in flight — hosts hold the submit while it runs. */
    onUploadingChange?: (uploading: boolean) => void;
    /** Mobile page: the picker opens the rear camera directly. */
    capture?: boolean;
    disabled?: boolean;
};

const TILE_SIZE = tileSizePx("l");

/** Whether every accepted type is an image (the tile then offers a photo). */
function takesImagesOnly(intake: IWorkflowTaskFileIntake): boolean {
    return intake.contentTypes.length > 0 && intake.contentTypes.every((type) => type.startsWith("image/"));
}

export default function TaskCaptureFiles({ taskHid, intake, files, onChanged, onUploadingChange, capture, disabled }: Props) {
    const t = useT();
    const inputRef = useRef<HTMLInputElement>(null);
    const nextId = useRef(0);
    const [uploads, setUploads] = useState<IActiveUpload[]>([]);
    const [error, setError] = useState<string | undefined>(undefined);

    const uploading = uploads.length > 0;
    useEffect(() => {
        onUploadingChange?.(uploading);
    }, [uploading, onUploadingChange]);

    const handleFiles = useCallback(async (picked: FileList | File[]) => {
        setError(undefined);
        const room = Math.max(0, intake.maxFiles - files.length);
        const selected = Array.from(picked).slice(0, room);
        if (picked.length > selected.length) setError(t("This task takes at most $count files", { "$count": intake.maxFiles }));
        for (const file of selected) {
            const id = nextId.current++;
            setUploads((current) => [...current, { id, name: file.name, percent: 0 }]);
            try {
                await uploadWorkflowTaskFile(taskHid, file, (percent) => {
                    setUploads((current) => current.map((entry) => (entry.id === id ? { ...entry, percent } : entry)));
                });
                onChanged();
            } catch (uploadFailure: unknown) {
                setError(uploadErrorMessage(uploadFailure));
            } finally {
                setUploads((current) => current.filter((entry) => entry.id !== id));
            }
        }
    }, [files.length, intake.maxFiles, onChanged, t, taskHid]);

    const remove = useCallback(async (fileId: string) => {
        setError(undefined);
        try {
            await removeWorkflowTaskFile(taskHid, fileId);
            onChanged();
        } catch (removeFailure: unknown) {
            setError(uploadErrorMessage(removeFailure));
        }
    }, [onChanged, taskHid]);

    const imagesOnly = takesImagesOnly(intake);
    const canAdd = !disabled && files.length + uploads.length < intake.maxFiles;

    return (
        <Box sx={{ mb: 1 }}>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                {files.map((file) => (
                    <Box key={file.file} title={file.filename} sx={{ position: "relative", width: TILE_SIZE, height: TILE_SIZE }}>
                        <FilePreview taskHid={taskHid} file={file} />
                        {!disabled && (
                            <IconButton
                                size="small"
                                aria-label={t("Remove file")}
                                onClick={() => void remove(file.file)}
                                sx={{ position: "absolute", top: -8, left: -8, backgroundColor: "background.paper", boxShadow: 1, zIndex: 1 }}
                            >
                                <CloseIcon fontSize="inherit" />
                            </IconButton>
                        )}
                    </Box>
                ))}
                {canAdd && (
                    <UploadTile
                        size={TILE_SIZE}
                        icon={imagesOnly ? <AddAPhotoOutlinedIcon /> : <UploadFileOutlinedIcon />}
                        label={imagesOnly ? <T>Add photo</T> : <T>Upload</T>}
                        onClick={() => inputRef.current?.click()}
                        onDropFiles={(dropped) => void handleFiles(dropped)}
                    />
                )}
            </Box>

            {uploads.length > 0 && (
                <Box sx={{ mt: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
                    {uploads.map((upload) => (
                        <Box key={upload.id}>
                            <Typography variant="caption">{upload.name}</Typography>
                            <LinearProgress variant="determinate" value={upload.percent} />
                        </Box>
                    ))}
                </Box>
            )}
            {error && <FormHelperText error>{error}</FormHelperText>}

            <input
                ref={inputRef}
                type="file"
                hidden
                multiple={intake.maxFiles > 1}
                accept={intake.contentTypes.length > 0 ? intake.contentTypes.join(",") : undefined}
                {...(capture && imagesOnly ? { capture: "environment" } : {})}
                onChange={(event) => {
                    if (event.target.files?.length) void handleFiles(event.target.files);
                    event.target.value = "";
                }}
            />
        </Box>
    );
}

/** An uploaded file as a tile: the image itself, or its extension badge. */
function FilePreview({ taskHid, file }: { taskHid: string; file: IWorkflowTaskFileWire }) {
    if (file.contentType.startsWith("image/")) {
        return (
            <Box
                component="img"
                src={workflowTaskFileUrl(taskHid, file.file)}
                alt={file.filename}
                sx={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 1, border: "1px solid", borderColor: "divider" }}
            />
        );
    }
    const extension = extensionOf(file.filename);
    return (
        <Box sx={{
            width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
            borderRadius: 1, border: "1px solid", borderColor: "divider",
        }}>
            <Typography variant="caption" sx={{ px: 0.75, borderRadius: 0.5, color: "#fff", backgroundColor: fileTypeColor(extension) }}>
                {extension.toUpperCase() || "FILE"}
            </Typography>
        </Box>
    );
}
