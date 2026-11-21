import type { IApp, IAppDocs } from "herp-types";
import { useMemo } from "react";
import { Card, CardContent, Divider, Stack, Typography } from "@mui/material";
import { relativeDirOf } from "herp-types/utils";
import { useT } from "../../../../components/translation/Translation";
import AppMarkdown from "../shared/AppMarkdown";
import AppReleaseNotes from "../shared/AppReleaseNotes";
import { docImageMap, docImagesOf } from "../shared/appDocs";

/**
 * @file The Info tab on the page of one app: the description, the readme and the release note of
 * the version that runs. When the docs cannot be read (a declared readme or docs folder that the
 * package does not ship), the tab says why below the description.
 */

export default function AppManageInfo({ app, docs, docsError }: { app: IApp; docs?: IAppDocs; docsError?: string }) {
    const t = useT();
    const readmeImages = useMemo(() => docImageMap(docs?.images, "readme"), [docs?.images]);
    const releaseImages = useMemo(() => docImagesOf(docs?.images, "release"), [docs?.images]);

    return (
        <Card>
            <CardContent>
                <Stack spacing={2}>
                    <Typography variant="body1">
                        {app.description || t("This app has no description.")}
                    </Typography>
                    {docsError && (
                        <Stack spacing={0.5}>
                            <Typography variant="body2" color="error">{t("The documentation of this app could not be read.")}</Typography>
                            <Typography variant="caption" color="text.secondary">{docsError}</Typography>
                        </Stack>
                    )}
                    {docs?.readme && (
                        <>
                            <Divider />
                            <AppMarkdown markdown={docs.readme.body} images={readmeImages} baseDir={relativeDirOf(docs.readme.name)} />
                        </>
                    )}
                    {docs?.release && (
                        <>
                            <Divider />
                            <Typography variant="subtitle2">{t("Release notes")}</Typography>
                            <AppReleaseNotes releases={[docs.release]} images={releaseImages} />
                        </>
                    )}
                </Stack>
            </CardContent>
        </Card>
    );
}
