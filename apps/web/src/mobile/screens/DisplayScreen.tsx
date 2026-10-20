import { Box } from "@mui/material";
import TaskDisplayBody from "../../components/workflowTasks/TaskDisplayBody";

/**
 * @file Mobile display screen: one record read-only through its display (default display when
 * none is given) inside the safe-area frame; the record rendering itself is the shared
 * TaskDisplayBody.
 */

type Props = {
    contentHid: string;
    /** The display to render; the entity's default display (else its first one) when omitted. */
    displayHid?: string;
    /** The screen has settled (rendered or failed) — with the title to show natively. */
    onLoaded: (title?: string) => void;
};

/**
 * One record through a display, read-only, as a full screen. Built like the record modal, not
 * like the display section: the record is published into the body's own data context (see
 * TaskDisplayBody).
 */
export default function DisplayScreen({ contentHid, displayHid, onLoaded }: Props) {
    return (
        <Box
            sx={{
                minHeight: "100dvh",
                boxSizing: "border-box",
                pt: "calc(16px + env(safe-area-inset-top))",
                pb: "calc(16px + env(safe-area-inset-bottom))",
                pl: "calc(16px + env(safe-area-inset-left))",
                pr: "calc(16px + env(safe-area-inset-right))",
            }}
        >
            <TaskDisplayBody contentHid={contentHid} displayHid={displayHid} onSettled={onLoaded} />
        </Box>
    );
}
