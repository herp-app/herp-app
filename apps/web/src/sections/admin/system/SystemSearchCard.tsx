import { useState } from "react";
import { Alert } from "herp-ui";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import {
    Box,
    Card,
    CardContent,
    CardHeader,
    Divider,
    FormControl,
    InputLabel,
    MenuItem,
    Select,
    Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import SyncIcon from "@mui/icons-material/Sync";
import HealingIcon from "@mui/icons-material/Healing";
import Config from "../../../Config";
import { useT } from "../../../components/translation/Translation";

interface SearchType {
    type: string;
    bundle: string;
    entity: string;
}

interface ReindexResult {
    types: Array<{ type: string; count: number }>;
    indexed: number;
}

interface RepairResult {
    types: Array<{ type: string; indexed: number; removed: number }>;
    indexed: number;
    removed: number;
}

const ALL = "__all__";

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/**
 * The System dashboard's search-index card: reindex and drift repair over `/system/search/*`.
 *
 * Mounted as the `search` slot override, alongside {@link SystemActionsCard}. Both operations
 * target a single content type or all of them; the result reports inline in the card (no toasts).
 * Repair is the one that heals drift — it removes stale index entries a plain reindex leaves behind.
 */
const SystemSearchCard = () => {
    const t = useT();
    const [target, setTarget] = useState<string>(ALL);
    const [busy, setBusy] = useState<"reindex" | "repair" | undefined>();
    const [result, setResult] = useState<{ severity: "success" | "error"; text: string }>();

    const { data: types } = useQuery<{ data: SearchType[]; length: number }>(
        [`/system/search/types`],
        { refetchOnWindowFocus: false, retry: false },
    );

    const bodyOf = (): { type?: string } => {
        if (target === ALL) {
            return {};
        }
        const selected = types?.data.find((type) => type.type === target);
        return selected ? { type: `${selected.bundle}/${selected.entity}` } : {};
    };

    const reindex = async () => {
        setBusy("reindex");
        setResult(undefined);
        try {
            const { data } = await Axios.post<ReindexResult>(`${Config.backend_uri}/system/search/reindex`, bodyOf());
            setResult({
                severity: "success",
                text: `${t("Reindexed")} ${data.indexed} ${t("document(s) across")} ${data.types.length} ${t("type(s).")}`,
            });
        } catch (e) {
            setResult({ severity: "error", text: messageOf(e, "Reindex failed") });
        } finally {
            setBusy(undefined);
        }
    };

    const repair = async () => {
        setBusy("repair");
        setResult(undefined);
        try {
            const { data } = await Axios.post<RepairResult>(`${Config.backend_uri}/system/search/repair`, bodyOf());
            setResult({
                severity: "success",
                text: `${t("Repaired")} ${data.types.length} ${t("type(s):")} ${data.indexed} ${t("indexed,")} ${data.removed} ${t("stale removed.")}`,
            });
        } catch (e) {
            setResult({ severity: "error", text: messageOf(e, "Repair failed") });
        } finally {
            setBusy(undefined);
        }
    };

    return (
        <Card variant="outlined">
            <CardHeader title={t("Search Index")} />
            <CardContent>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {t("Rebuild the full-text search index from content. Repair also removes stale entries — index hits that point to content that no longer exists.")}
                </Typography>
                <Divider sx={{ mb: 2 }} />

                <FormControl size="small" fullWidth sx={{ mb: 2 }}>
                    <InputLabel id="search-target-label">{t("Target")}</InputLabel>
                    <Select
                        labelId="search-target-label"
                        label={t("Target")}
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                        disabled={busy !== undefined}
                    >
                        <MenuItem value={ALL}>{t("All types")}</MenuItem>
                        {types?.data.map((type) => (
                            <MenuItem key={type.type} value={type.type}>{type.type}</MenuItem>
                        ))}
                    </Select>
                </FormControl>

                {/* The buttons wrap under each other on a narrow card instead of breaking their labels. */}
                <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, mb: result ? 2 : 0 }}>
                    <LoadingButton
                        size="small"
                        sx={{ whiteSpace: "nowrap" }}
                        variant="outlined"
                        loading={busy === "reindex"}
                        disabled={busy !== undefined}
                        startIcon={<SyncIcon />}
                        onClick={reindex}
                    >
                        {t("Reindex")}
                    </LoadingButton>
                    <LoadingButton
                        size="small"
                        variant="outlined"
                        sx={{ whiteSpace: "nowrap" }}
                        color="warning"
                        loading={busy === "repair"}
                        disabled={busy !== undefined}
                        startIcon={<HealingIcon />}
                        onClick={repair}
                    >
                        {t("Repair drift")}
                    </LoadingButton>
                </Box>

                {result && (
                    <Alert severity={result.severity} onClose={() => setResult(undefined)}>
                        {result.text}
                    </Alert>
                )}
            </CardContent>
        </Card>
    );
};

export default SystemSearchCard;
