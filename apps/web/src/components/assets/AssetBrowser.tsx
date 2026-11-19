import type { IAssetType, IFilter, IValues, IView } from "herp-types";
import { LinearProgress } from "herp-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Box,
    Button,
    ButtonGroup,
    IconButton,
    Menu,
    MenuItem,
    Tooltip,
    Typography,
} from "@mui/material";
import SettingsIcon from "@mui/icons-material/Settings";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import { useAtomValue, useSetAtom } from "jotai";
import T, { useT } from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import useContent from "../../utils/useContent";
import useLocalStorage from "../../utils/useLocalStorage";
import { getHid } from "../../utils/helper";
import { queryClient } from "../../Initializer";
import {
    ViewProvider, viewDataAtom, viewDataFetchingAtom, viewQueryAtom, setViewQueryAtom,
} from "../views/ViewContext";
import ViewFilter from "../views/viewFilter/ViewFilter";
import ViewPagination from "../views/ViewPagination";
import AssetThumb from "./AssetThumb";
import AssetViewer from "./AssetViewer";
import { tileSizePx, uploadAsset, type AssetTileSize } from "./assetUtils";

const CONTENT_PATH = "/content/system/assets";
const REQUEST_PATH = "content/system/assets";

/** Page-size steps offered in the settings menu (kanban-aligned). */
const LIMIT_STEPS = [25, 50, 100, 250, 500];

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
 * so app-delivered meta like OCR text is findable). The AssetType is a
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
        defaultLimit: 50,
    }) as unknown as IView, []);

    return (
        <ViewProvider configuration={configuration} requestPath={REQUEST_PATH} baseFilter={baseFilter}>
            <AssetBrowserInner {...props} />
        </ViewProvider>
    );
}


/** Cog menu (kanban-style): list size + tile size live here. */
function AssetBrowserSettings({ tileSize, onTileSizeChange }: {
    tileSize: AssetTileSize;
    onTileSizeChange: (size: AssetTileSize) => void;
}) {
    const query = useAtomValue(viewQueryAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

    return <>
        <IconButton size="small" onClick={(event) => setAnchorEl(event.currentTarget)}>
            <SettingsIcon fontSize="small" />
        </IconButton>
        <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={() => setAnchorEl(null)}>
            <MenuItem>
                <T>Number of Items:</T>
                <ButtonGroup sx={{ ml: 1 }} size="small">
                    {LIMIT_STEPS.map((no) => (
                        <Button
                            key={no}
                            variant={no === query.limit ? "contained" : "outlined"}
                            onClick={() => setQuery({ skip: 0, limit: no })}
                        >{no}</Button>
                    ))}
                </ButtonGroup>
            </MenuItem>
            <MenuItem>
                <T>Tile size:</T>
                <ButtonGroup sx={{ ml: 1 }} size="small">
                    {(["s", "m", "l", "xl"] as AssetTileSize[]).map((option) => (
                        <Button
                            key={option}
                            variant={option === tileSize ? "contained" : "outlined"}
                            sx={{ textTransform: "none" }}
                            onClick={() => onTileSizeChange(option)}
                        >{option}</Button>
                    ))}
                </ButtonGroup>
            </MenuItem>
        </Menu>
    </>;
}

function AssetBrowserInner({
    mode, assetTypes, multiple = false, selected = [], onSelectionChange, onOpenAsset, activeAssetHid,
}: AssetBrowserProps) {
    const t = useT();
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const [tileSize, setTileSize] = useLocalStorage<AssetTileSize>("assetBrowser.tileSize", "m");
    const [uploads, setUploads] = useState<Record<string, number>>({});
    const [uploadError, setUploadError] = useState<string | undefined>(undefined);
    const [uploadMenuAnchor, setUploadMenuAnchor] = useState<HTMLElement | null>(null);
    const pendingUploadType = useRef<string | undefined>(undefined);
    const [viewer, setViewer] = useState<IValues | undefined>(undefined);

    const viewData = useAtomValue(viewDataAtom) ?? { data: [], length: 0 };
    const fetching = useAtomValue(viewDataFetchingAtom);
    const query = useAtomValue(viewQueryAtom);
    const setQuery = useSetAtom(setViewQueryAtom);

    // A restored query may carry a limit from an older default (e.g. 60) —
    // normalise to the offered steps so the settings chooser always matches.
    useEffect(() => {
        if (query.limit !== undefined && !LIMIT_STEPS.includes(query.limit)) {
            setQuery({ skip: 0, limit: 50 });
        }
    }, [query.limit, setQuery]);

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
                            <AssetBrowserSettings tileSize={tileSize} onTileSizeChange={setTileSize} />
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
            {fetching && activeUploads.length === 0 && <LinearProgress />}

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

            <Box sx={{ alignSelf: "center" }}>
                <ViewPagination />
            </Box>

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
