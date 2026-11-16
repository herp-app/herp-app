import type { IAppDocPage, IAppReleaseImage } from "herp-types";
import { useCallback, useMemo, useState } from "react";
import { Card, CardContent, Grid, List, ListItemButton, ListItemText } from "@mui/material";
import { relativeDirOf } from "herp-types/utils";
import AppMarkdown from "../../shared/AppMarkdown";
import { docImageMap, docPageLinkResolver } from "../../shared/appDocs";

/**
 * @file The Documentation tab on the page of one app: the list of pages on the left and the open
 * page on the right. `index.md` opens first. A page opens from the list or from a relative `.md`
 * link on another page. Images resolve relative to the open page. The list is only there when the
 * app ships more than one page.
 */

export default function AppManageDocs({ pages, images }: { pages: Array<IAppDocPage>; images?: Array<IAppReleaseImage> }) {
    const [openName, setOpenName] = useState<string>();
    // A page that is gone after an update opens the first page again.
    const page = pages.find((entry) => entry.name === openName) ?? pages[0];

    const pageNames = useMemo(() => pages.map((entry) => entry.name), [pages]);
    const docsImages = useMemo(() => docImageMap(images, "docs"), [images]);
    const resolveLink = useMemo(() => docPageLinkResolver(pageNames, page?.name ?? ""), [pageNames, page?.name]);
    const onNavigate = useCallback((name: string) => setOpenName(name), []);

    if (!page) {
        return null;
    }

    const content = (
        <AppMarkdown
            markdown={page.body}
            images={docsImages}
            baseDir={relativeDirOf(page.name)}
            resolveLink={resolveLink}
            onNavigate={onNavigate}
        />
    );

    return (
        <Card>
            <CardContent>
                {pages.length > 1
                    ? (
                        <Grid container spacing={2}>
                            <Grid item xs={3}>
                                <List dense disablePadding component="nav">
                                    {pages.map((entry) => (
                                        <ListItemButton key={entry.name} selected={entry.name === page.name} onClick={() => onNavigate(entry.name)}>
                                            <ListItemText primary={entry.title ?? entry.name} />
                                        </ListItemButton>
                                    ))}
                                </List>
                            </Grid>
                            <Grid item xs={9}>{content}</Grid>
                        </Grid>
                    )
                    : content}
            </CardContent>
        </Card>
    );
}
