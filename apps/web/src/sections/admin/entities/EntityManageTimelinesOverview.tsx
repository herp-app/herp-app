import type { ITimeline, IEntity } from "herp-types";
import { Box, Button, Card, CardContent, CardHeader, Divider, IconButton, List, ListItem, ListItemText, Typography } from "@mui/material";
import T from "../../../components/translation/Translation";
import useConfiguration from "../../../utils/useConfiguration";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import React from "react";
import EditIcon from '@mui/icons-material/Edit';

type Props = {
    entity: IEntity;
}

/**
 * Per-entity Timelines card. A timeline references its entity via `target`, and
 * multiple timelines per entity are allowed (e.g. different plug-in sources).
 */
export default function EntityManageTimelinesOverview(props: Props) {
    const { entity } = props;
    const { data: timelines, isLoading } = useConfiguration<{ data: Array<ITimeline>; length: number }>(
        `/timelines?filter={"_hid": "", "fields": {"target": {"$eq": "${entity._hid.toString()}"}}}`,
    );

    return <Card>
        <CardHeader
            title={<T>Timelines</T>}
            subheader={<T>Activity feeds for this entity — change history, comments and plug-in sources.</T>}
            titleTypographyProps={{ variant: "h4", component: "h2" }}
            action={
                <MenuAction menu={getAdminMenu("timelineCreate")}>
                    <Button>Add</Button>
                </MenuAction>
            }
        />
        <CardContent>
            {(!timelines || timelines.length <= 0) && !isLoading && <Box>
                <T>No timelines were created yet</T>
            </Box>}

            {timelines && <List>
                {timelines.data.map(timeline => <React.Fragment key={timeline.name}>
                    <ListItem
                        alignItems="flex-start"
                        secondaryAction={
                            <MenuAction menu={getAdminMenu("timelineDesigner")} item={timeline}>
                                <IconButton edge="end" aria-label="edit">
                                    <EditIcon />
                                </IconButton>
                            </MenuAction>
                        }
                    >
                        <ListItemText
                            primary={timeline.label}
                            secondary={
                                <Typography sx={{ display: 'inline' }} component="span" variant="body2" color="text.primary">
                                    {timeline.description}
                                </Typography>
                            }
                        />
                    </ListItem>
                    <Divider variant="inset" component="li" />
                </React.Fragment>)}
            </List>}
        </CardContent>
    </Card>;
}
