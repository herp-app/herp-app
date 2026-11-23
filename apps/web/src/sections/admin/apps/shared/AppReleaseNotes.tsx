import type { IParsedAppRelease, IAppReleaseImage } from "herp-types";
import { Text } from "herp-ui";
import { useMemo, useState } from "react";
import { Box, Chip, Collapse, ListItemButton } from "@mui/material";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { useT } from "../../../../components/translation/Translation";
import AppMarkdown from "./AppMarkdown";
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file The release notes of the versions a step covers (an update of an app, the core update)
 * and of the running version on the page of an app. The markdown itself renders in AppMarkdown,
 * which keeps an app's text away from everything the rest of the ui understands.
 */

/** Package-shipped images by the path the notes reference, resolved to data: URIs. */
type ReleaseImageMap = Map<string, string>;

/**
 * One version's notes as a collapsible node: the version, what the app calls the release, and a
 * badge when it says the change is breaking.
 */
function ReleaseNode({ release, initiallyOpen, images }: { release: IParsedAppRelease; initiallyOpen: boolean; images: ReleaseImageMap }) {
    const [open, setOpen] = useState(initiallyOpen);
    const t = useT();

    return (
        <Box>
            <ListItemButton onClick={() => setOpen((value) => !value)} sx={{ px: 0, py: 0.25 }}>
                <ChevronRightIcon
                    fontSize="small"
                    sx={{ mr: 0.5, transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                />
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Text variant="body2">{release.version}</Text>
                    {(release.title || release.date) && (
                        <Text variant="caption" color="muted">
                            {[release.title, release.date].filter(Boolean).join(" · ")}
                        </Text>
                    )}
                </Box>
                {release.breaking && (
                    <Chip size="small" variant="outlined" color="warning" label={t("Needs attention")} />
                )}
            </ListItemButton>
            <Collapse in={open}>
                {release.body.trim()
                    ? (
                        <Box sx={{ pl: 4, pr: 1, pb: 1 }}>
                            <AppMarkdown markdown={release.body} images={images} />
                        </Box>
                    )
                    : (
                        <Text className={u.pl4} variant="caption" color="muted">
                            {t("This version ships no notes.")}
                        </Text>
                    )}
            </Collapse>
        </Box>
    );
}

/**
 * What the app says about the versions this step covers, newest first.
 *
 * The newest is open to begin with — it is the one the operator is deciding about; the ones below
 * are the path that leads there and are read only when something looks off.
 */
export default function AppReleaseNotes({ releases, images }: { releases: Array<IParsedAppRelease>; images?: Array<IAppReleaseImage> }) {
    const imageMap = useMemo(
        () => new Map((images ?? []).map((image) => [image.path, `data:${image.mimeType};base64,${image.content}`])),
        [images],
    );

    return (
        <Box>
            {releases.map((release, index) => (
                <ReleaseNode key={release.version} release={release} initiallyOpen={index === 0} images={imageMap} />
            ))}
        </Box>
    );
}
