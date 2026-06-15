import { useSetAtom } from "jotai";
import { Box, Typography } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import T from "../translation/Translation";
import { paletteOpenAtom } from "../../app/AppContext";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Always-visible search bar in the AppBar that opens the command palette. */
export default function PaletteTrigger() {
    const setOpen = useSetAtom(paletteOpenAtom);

    return (
        <Box
            role="button"
            tabIndex={0}
            onClick={() => setOpen(true)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); } }}
            sx={{
                display: "flex",
                alignItems: "center",
                gap: 1,
                px: 1.5,
                py: 0.5,
                width: { xs: 160, sm: 320 },
                bgcolor: "rgba(255,255,255,0.15)",
                borderRadius: 1,
                cursor: "pointer",
                color: "rgba(255,255,255,0.9)",
                "&:hover": { bgcolor: "rgba(255,255,255,0.25)" },
            }}
        >
            <SearchIcon fontSize="small" />
            <Typography variant="body2" noWrap sx={{ flexGrow: 1 }}><T>Search…</T></Typography>
            <Box
                component="kbd"
                sx={{ px: 0.5, fontSize: 11, lineHeight: 1.6, border: 1, borderColor: "rgba(255,255,255,0.4)", borderRadius: 0.5 }}
            >
                {isMac ? "⌘K" : "Ctrl K"}
            </Box>
        </Box>
    );
}
