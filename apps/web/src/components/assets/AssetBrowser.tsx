import type { IAssetType, IFilter, IValues, IView } from "herp-types";
import { useCallback, useMemo, useRef, useState } from "react";
import {
    Box, IconButton, LinearProgress, Menu, MenuItem,
    Pagination, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import { useAtomValue, useSetAtom } from "jotai";
import T, { useT } from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import useContent from "../../utils/useContent";
import { getHid } from "../../utils/helper";
import { queryClient } from "../../Initializer";
import {
    ViewProvider, viewDataAtom, viewDataFetchingAtom, viewQueryAtom, setViewQueryAtom,
} from "../views/ViewContext";
import ViewFilter from "../views/viewFilter/ViewFilter";
import AssetThumb from "./AssetThumb";
import AssetViewer from "./AssetViewer";
import { tileSizePx, uploadAsset, type AssetTileSize } from "./assetUtils";

const CONTENT_PATH = "/content/system/assets";
const REQUEST_PATH = "content/system/assets";

/** Pseudo view config: gives the provider a stable identity (localStorage
 *  persistence of query/filters) without a yml view — the browser renders
 *  its own tile grid instead of a view type. */
const BROWSER_VIEW_HID = "View.6b0000000000000000000150";

export interface AssetBrowserProps {
    /** `manage` = admin CRUD browsing; `select` = picking assets. */
    mode: "manage" | "select";
    /** Restrict to these AssetType hids (fixed, invisible pre-filter). */
    assetTypes?: string[];
    /** select mode: allow picking more than one asset. */
    multiple?: boolean;
    /** select mode: controlled selection (asset hids). */
    selected?: string[];
    onSelectionChange?: (hids: string[]) => void;
    /** manage mode: tile click (open the detail sidebar). */
    onOpenAsset?: (asset: IValues) => void;
    /** manage mode: currently opened asset (tile highlight). */
    activeAssetHid?: string;
}

/**
 * The asset list — a tile grid over `system__assets` driven by the standard
 * view machinery: ViewProvider owns query/fetching, ViewFilter provides the
 * system-wide search + filter bar (free text runs through the search engine,
 * so service-delivered meta like OCR text is findable). The AssetType is a
 * reference field, so the filter form offers it as a normal picker condition
 * (scales to dozens of types); a fixed `assetTypes` prop becomes an
 * invisible baseFilter (picker use). Two modes share the machinery: `manage` (admin
 * section; upload + detail sidebar) and `select` (single/multi picking,
 * double-click opens the viewer).
 */
function AssetBrowser(props: AssetBrowserProps) {
    const baseFilter = useMemo(() => {
        const fields: Record<string, unknown> = { deleted: { $ne: true } };
        if (props.assetTypes?.length) fields.assetType = { $in: props.assetTypes };
        return JSON.stringify({ _hid: "", fields });
    }, [props.assetTypes]);

    const configuration = useMemo(() => ({
        _hid: BROWSER_VIEW_HID,
        type: "view",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "assetBrowser",
        label: "Assets",
        viewType: {},
        defaultSort: '{"createdAt":-1}',
        defaultLimit: 60,
    }) as unknown as IView, []);

    return (
        <ViewProvider configuration={configuration} requestPath={REQUEST_PATH} baseFilter={baseFilter}>
            <AssetBrowserInner {...props} />
        </ViewProvider>
    );
}

function AssetBrowserInner({
    mode, assetTypes, multiple = false, selected = [], onSelectionChange, onOpenAsset, activeAssetHid,
}: AssetBrowserProps) {
    const t = useT();
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const [tileSize, setTileSize] = useState<AssetTileSize>("m");
    const [uploads, setUploads] = useState<Record<string, number>>({});
    const [uploadError, setUploadError] = useState<string | undefined>(undefined);
    const [uploadMenuAnchor, setUploadMenuAnchor] = useState<HTMLElement | null>(null);
    const pendingUploadType = useRef<string | undefined>(undefined);
    const [viewer, setViewer] = useState<IValues | undefined>(undefined);

    const viewData = useAtomValue(viewDataAtom) ?? { data: [], length: 0 };
    const fetching = useAtomValue(viewDataFetchingAtom);
    const query = useAtomValue(viewQueryAtom);
    const setQuery = useSetAtom(setViewQueryAtom);

    const filterSchema = useConfiguration<IFilter>(`${CONTENT_PATH}/filter-schema`).data;

    const { data: typesResponse } = useContent<IAssetType>("/asset-types");
    // A fixed pre-filter limits which types exist in this browser instance.
    const availableTypes = useMemo(() => {
        const all = typesResponse?.data ?? [];
        if (!assetTypes?.length) return all;
        return all.filter((assetType) => assetTypes.includes(getHid(assetType)));
    }, [typesResponse, assetTypes]);

    const refresh = useCallback(() => {
        void queryClient.invalidateQueries({
            predicate: (entry) => String(entry.queryKey[0] ?? "").startsWith(CONTENT_PATH),
        });
    }, []);

    const toggleSelection = useCallback((hid: string) => {
        if (!onSelectionChange) return;
        if (multiple) {
            onSelectionChange(selected.includes(hid) ? selected.filter((entry) => entry !== hid) : [...selected, hid]);
        } else {
            onSelectionChange(selected.includes(hid) ? [] : [hid]);
        }
    }, [multiple, onSelectionChange, selected]);

    const handleFiles = useCallback(async (files: FileList | File[], assetTypeHid: string) => {
        setUploadError(undefined);
        for (const file of Array.from(files)) {
            setUploads((current) => ({ ...current, [file.name]: 0 }));
            try {
                await uploadAsset({
                    file,
                    assetType: assetTypeHid,
                    onProgress: (percent) => setUploads((current) => ({ ...current, [file.name]: percent })),
                });
            } catch (failure: any) {
                setUploadError(failure?.response?.data?.message ?? failure?.message ?? "Upload failed");
            } finally {
                setUploads((current) => {
                    const { [file.name]: _done, ...rest } = current;
                    return rest;
                });
            }
        }
        refresh();
    }, [refresh]);

    // Upload needs a target AssetType: taken directly when only one type is
    // in play, otherwise picked from a small menu before the file dialog.
    const startUpload = useCallback((anchor: HTMLElement) => {
        if (availableTypes.length === 1) {
            pendingUploadType.current = getHid(availableTypes[0]);
            uploadInputRef.current?.click();
        } else {
            setUploadMenuAnchor(anchor);
        }
    }, [availableTypes]);

    const activeUploads = Object.entries(uploads);
    const limit = query.limit ?? 60;
    const page = Math.floor((query.skip ?? 0) / limit) + 1;
    const totalPages = Math.max(1, Math.ceil((viewData.length ?? 0) / limit));
    const size = tileSizePx(tileSize);

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1, minHeight: 0, flex: 1 }}>
            {/* The system-wide filter bar (search → search engine, filter form,
                saved filters) + browser-specific addons. */}
            {filterSchema && (
                <ViewFilter
                    filterSchema={filterSchema}
                    filterAddons={
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
                            <ToggleButtonGroup
                                size="small"
                                exclusive
                                value={tileSize}
                                onChange={(_event, value) => value && setTileSize(value as AssetTileSize)}
                            >
                                {(["s", "m", "l", "xl"] as AssetTileSize[]).map((option) => (
                                    <ToggleButton key={option} value={option} sx={{ px: 1, textTransform: "none" }}>{option}</ToggleButton>
                                ))}
                            </ToggleButtonGroup>
                            {mode === "manage" && (
                                <Tooltip title={t("Upload files")}>
                                    <IconButton size="small" color="primary" onClick={(event) => startUpload(event.currentTarget)}>
                                        <UploadFileOutlinedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Box>
                    }
                />
            )}

            {activeUploads.length > 0 && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                    {activeUploads.map(([name, percent]) => (
                        <Box key={name}>
                            <Typography variant="caption">{name}</Typography>
                            <LinearProgress variant="determinate" value={percent} />
                        </Box>
                    ))}
                </Box>
            )}
            {uploadError && <Typography variant="caption" color="error">{t(uploadError)}</Typography>}
            {fetching && activeUploads.length === 0 && <LinearProgress sx={{ height: 2 }} />}

            {/* Tile grid. */}
            <Box
                sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignContent: "flex-start", overflowY: "auto", flex: 1, minHeight: 0, pt: 1 }}
                onDragOver={(event) => { if (mode === "manage" && availableTypes.length === 1) event.preventDefault(); }}
                onDrop={(event) => {
                    if (mode !== "manage" || availableTypes.length !== 1 || !event.dataTransfer.files?.length) return;
                    event.preventDefault();
                    void handleFiles(event.dataTransfer.files, getHid(availableTypes[0]));
                }}
            >
                {viewData.data.map((asset) => {
                    const hid = getHid(asset);
                    const isSelected = mode === "select" ? selected.includes(hid) : activeAssetHid === hid;
                    return (
                        <Box
                            key={hid}
                            onClick={() => mode === "select" ? toggleSelection(hid) : onOpenAsset?.(asset)}
                            onDoubleClick={() => setViewer(asset)}
                            sx={{
                                borderRadius: 1,
                                p: 0.5,
                                outline: isSelected ? "2px solid" : "2px solid transparent",
                                outlineColor: isSelected ? "primary.main" : "transparent",
                                backgroundColor: isSelected ? "action.selected" : "transparent",
                                "&:hover": { backgroundColor: "action.hover" },
                            }}
                        >
                            <AssetThumb asset={asset} size={size} />
                        </Box>
                    );
                })}
                {!fetching && viewData.data.length === 0 && (
                    <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                        <T>No assets found</T>
                    </Typography>
                )}
            </Box>

            {totalPages > 1 && (
                <Pagination
                    count={totalPages}
                    page={page}
                    onChange={(_event, value) => setQuery({ skip: (value - 1) * limit })}
                    size="small"
                    sx={{ alignSelf: "center" }}
                />
            )}

            <input
                ref={uploadInputRef}
                type="file"
                hidden
                multiple
                onChange={(event) => {
                    const assetTypeHid = pendingUploadType.current;
                    if (event.target.files?.length && assetTypeHid) void handleFiles(event.target.files, assetTypeHid);
                    event.target.value = "";
                    pendingUploadType.current = undefined;
                }}
            />
            <Menu anchorEl={uploadMenuAnchor} open={!!uploadMenuAnchor} onClose={() => setUploadMenuAnchor(null)}>
                {availableTypes.map((assetType) => (
                    <MenuItem
                        key={getHid(assetType)}
                        onClick={() => {
                            pendingUploadType.current = getHid(assetType);
                            setUploadMenuAnchor(null);
                            uploadInputRef.current?.click();
                        }}
                    >
                        {String(assetType.label ?? assetType.name)}
                    </MenuItem>
                ))}
            </Menu>

            {viewer && (
                <AssetViewer asset={viewer} open={!!viewer} onClose={() => setViewer(undefined)} />
            )}
        </Box>
    );
}

export default AssetBrowser;
