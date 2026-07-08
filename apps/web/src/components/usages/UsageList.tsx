import type { IValues } from "herp-types";
import { useMemo } from "react";
import { Box, Chip, Typography } from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import T from "../translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, getLabel } from "../../utils/helper";
import useTabNavigate from "../../app/tabs/useTabNavigate";

interface IUsageGroup extends IValues {
    entityLabel: string;
    fieldLabel: string;
    contents: IValues[];
    total: number;
}

/**
 * Generic "used in" list for any content record: every record that references
 * it, grouped by entity + field, each a click-through chip. Backed by the
 * generic usage lookup (GET /usages/:hid). Reused by the asset browser sidebar
 * and the `usages` layout element.
 */
export default function UsageList({ contentHid }: { contentHid: string }) {
    const { goToContent } = useTabNavigate();
    const { data: usages } = useConfiguration<{ data: IUsageGroup[]; length: number }>(
        contentHid ? `/usages/${contentHid}` : undefined,
        { staleTime: 1000 * 30 },
    );
    const usageGroups = useMemo(() => usages?.data ?? [], [usages]);

    if (usageGroups.length === 0) {
        return <Typography variant="caption" color="text.secondary"><T>No usages found</T></Typography>;
    }

    return (
        <>
            {usageGroups.map((group) => (
                <Box key={`${group.entityLabel}-${group.fieldLabel}`} sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                    <Typography variant="caption" color="text.secondary">
                        {group.entityLabel} · {group.fieldLabel}{group.total > group.contents.length ? ` (${group.contents.length}/${group.total})` : ""}
                    </Typography>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                        {group.contents.map((content) => (
                            <Chip
                                key={getHid(content)}
                                size="small"
                                variant="outlined"
                                icon={<OpenInNewIcon />}
                                label={getLabel(content)}
                                onClick={() => { void goToContent(getHid(content)); }}
                            />
                        ))}
                    </Box>
                </Box>
            ))}
        </>
    );
}
