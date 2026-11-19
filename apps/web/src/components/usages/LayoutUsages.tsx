import { useAtomValue } from "jotai";
import { Text } from "herp-ui";
import { Box } from "@mui/material";
import T from "../translation/Translation";
import { getHid } from "../../utils/helper";
import { displayStateAtom } from "../displays/DisplayContext";
import UsageList from "./UsageList";

/**
 * `usages` layout element: renders the generic "used in" list for the record
 * the surrounding Display is rendering (its hid is read from the display data
 * context). Entity-agnostic — placeable on any entity's display.
 */
export default function LayoutUsages({ title }: { title?: string }) {
    const { values } = useAtomValue(displayStateAtom);
    const hid = getHid(values);
    if (!hid) return null;

    return (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
            <Text variant="subtitle2">{title || <T>Used in</T>}</Text>
            <UsageList contentHid={hid} />
        </Box>
    );
}
