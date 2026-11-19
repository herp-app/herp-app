import type { IAssetType, IFieldAsset, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import { LinearProgress } from "herp-ui";
import { useCallback, useRef, useState } from "react";
import {
    Box,
    FormHelperText,
    IconButton,
    Tooltip,
    Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import LinkIcon from "@mui/icons-material/Link";
import FieldEditedUsersDefaultWrapper from "../../../forms/fieldsLayer/FieldEditedUsersDefault";
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";
import T, { useT } from "../../../translation/Translation";
import useConfiguration from "../../../../utils/useConfiguration";
import { getHid } from "../../../../utils/helper";
import AssetThumb from "../../../assets/AssetThumb";
import AssetBrowserModal from "../../../assets/AssetBrowserModal";
import AssetViewer from "../../../assets/AssetViewer";
import { tileSizePx, uploadAsset } from "../../../assets/assetUtils";
import { isFieldInputDisabled } from "../../FieldUtils";

/**
 * @file Default input widget of a single asset field: preview of the current file plus an upload
 * drop-zone that links the created Asset.
 */

type AssetValue = string | IValues | null | undefined;

/**
 * Default input widget for the (single-value) `asset` field type: current
 * file as preview thumb, plus a drop-zone / file-picker that uploads into
 * the field's AssetType (extension filter from its `allowed`) and links the
 * created Asset hid. Lists of files are `FieldMultiple` with `items: asset`
 * — rendered by `FieldMultipleAssetDefault`, not by this widget.
 */
function FieldAssetDefault(props: IFieldsInputWidgetProps<AssetValue, IFieldAsset, IFieldWidget>) {
    const { value, field, onChange, onBlur, error, errorShow, editedUsers, widget, formConfiguration } = props;
    // A read-only field shows its file, which still opens; uploading, linking and removing go.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const t = useT();
    const inputRef = useRef<HTMLInputElement>(null);
    const [uploadProgress, setUploadProgress] = useState<{ name: string; percent: number } | undefined>(undefined);
    const [uploadError, setUploadError] = useState<string | undefined>(undefined);
    const [viewerOpen, setViewerOpen] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);

    const assetTypeHid = getHid(field.assetType);
    const { data: assetType } = useConfiguration<IAssetType>(assetTypeHid ? `/asset-types/${assetTypeHid}` : undefined);
    const accept = assetType?.allowed?.extensions?.length
        ? assetType.allowed.extensions.map((extension) => `.${extension}`).join(",")
        : undefined;

    const hid = getHid(value);
    const size = tileSizePx(widget?.configuration?.size as string | undefined);

    const commit = useCallback((next: string | null) => {
        onChange(next);
        onBlur(next);
    }, [onChange, onBlur]);

    const handleFile = useCallback(async (file: File) => {
        setUploadError(undefined);
        setUploadProgress({ name: file.name, percent: 0 });
        try {
            const created = await uploadAsset({
                file,
                assetType: assetTypeHid,
                onProgress: (percent) => setUploadProgress({ name: file.name, percent }),
            });
            const createdHid = getHid(created);
            if (createdHid) commit(createdHid);
        } catch (uploadFailure: any) {
            setUploadError(uploadFailure?.response?.data?.message ?? uploadFailure?.message ?? "Upload failed");
        } finally {
            setUploadProgress(undefined);
        }
    }, [assetTypeHid, commit]);

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <OutlinedFieldset id={getHid(field._hid)} error={!!(errorShow && (error || uploadError))} required={!field.optional} label={<T>{field.label}</T>}>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.5 }}>
                {hid && (
                    <Box sx={{ position: "relative" }}>
                        <AssetThumb asset={typeof value === "object" && value ? value : hid} size={size} onClick={() => setViewerOpen(true)} />
                        {/* Top-left — the top-right corner belongs to the file-type flag. */}
                        {!disabled && <IconButton
                            size="small"
                            aria-label={t("Remove file")}
                            onClick={() => commit(null)}
                            sx={{ position: "absolute", top: -8, left: -8, backgroundColor: "background.paper", boxShadow: 1, zIndex: 1 }}
                        >
                            <CloseIcon fontSize="inherit" />
                        </IconButton>}
                    </Box>
                )}

                {!hid && !disabled && (
                    <Box
                        onClick={() => inputRef.current?.click()}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                            event.preventDefault();
                            const file = event.dataTransfer.files?.[0];
                            if (file) void handleFile(file);
                        }}
                        sx={{
                            width: size,
                            height: size,
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            border: "1px dashed",
                            borderColor: "divider",
                            borderRadius: 1,
                            cursor: "pointer",
                            color: "text.secondary",
                            "&:hover": { borderColor: "primary.main", color: "primary.main" },
                        }}
                    >
                        <UploadFileOutlinedIcon />
                        <Typography variant="caption"><T>Upload</T></Typography>
                    </Box>
                )}
                {!hid && !disabled && (
                    <Tooltip title={t("Link existing asset")}>
                        <Box
                            onClick={() => setPickerOpen(true)}
                            sx={{
                                width: size,
                                height: size,
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "center",
                                justifyContent: "center",
                                border: "1px dashed",
                                borderColor: "divider",
                                borderRadius: 1,
                                cursor: "pointer",
                                color: "text.secondary",
                                "&:hover": { borderColor: "primary.main", color: "primary.main" },
                            }}
                        >
                            <LinkIcon />
                            <Typography variant="caption"><T>Link</T></Typography>
                        </Box>
                    </Tooltip>
                )}
            </Box>

            {uploadProgress && (
                <Box sx={{ mt: 1 }}>
                    <Typography variant="caption">{uploadProgress.name}</Typography>
                    <LinearProgress variant="determinate" value={uploadProgress.percent} />
                </Box>
            )}

            {field.description && <FormHelperText error={false}><T>{field.description}</T></FormHelperText>}
            {accept && !hid && !disabled && <FormHelperText error={false}>{t("Allowed")}: {accept}</FormHelperText>}
            {uploadError && <FormHelperText>{t(uploadError)}</FormHelperText>}
            {errorShow && error && <FormHelperText>{t(error)}</FormHelperText>}

            <input
                ref={inputRef}
                type="file"
                hidden
                accept={accept}
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleFile(file);
                    event.target.value = "";
                }}
            />

            {pickerOpen && (
                <AssetBrowserModal
                    open={pickerOpen}
                    assetTypes={assetTypeHid ? [assetTypeHid] : undefined}
                    onApply={(hids) => { if (hids[0]) commit(hids[0]); }}
                    onClose={() => setPickerOpen(false)}
                />
            )}
            {viewerOpen && hid && (
                <AssetViewer asset={typeof value === "object" && value ? value : hid} open={viewerOpen} onClose={() => setViewerOpen(false)} />
            )}
        </OutlinedFieldset>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldAssetDefault;
