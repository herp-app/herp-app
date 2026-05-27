import type { IEntity, IView } from "herp-types"
import { Box, Button, Card, CardContent, CardHeader, Chip, Divider, IconButton, List, ListItem, ListItemText, Typography } from "@mui/material";
import T from "../../../components/translation/Translation";
import useConfiguration from "../../../utils/useConfiguration";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import React from "react";
import EditIcon from '@mui/icons-material/Edit';

type Props = {
    entity: IEntity;
}

export default function EntityManageViewsOverview(props: Props) {
    const {entity} = props;
    const {data: views, isLoading} = useConfiguration<{data: Array<IView>; length: number}>(
        `/views?filter={"_hid": "", "fields": {"entity": {"$eq": "${entity._hid.toString()}"}}}`
    );

    return <Card>
        <CardHeader
            title={<T>Views</T>}
            subheader={<T>Manage all views of this entity. Configure tables, kanban boards and the data they expose.</T>}
            titleTypographyProps={{
                variant: "h4",
                component: "h2",
            }}
            action={
            <MenuAction
                menu={getAdminMenu("viewCreateInEntity")}
            >
                <Button>Add</Button>
            </MenuAction>
            }
        />
        <CardContent>

            {(!views || views.length <= 0) && !isLoading && <Box>
                <T>No views where created yet</T>
            </Box>}

            {views && <List>
                {views.data.map(view => {
                    const kind = view.viewType?.table
                        ? 'Table'
                        : view.viewType?.kanban
                            ? 'Kanban'
                            : '—';
                    return <React.Fragment key={view.name}>
                        <ListItem
                            alignItems="flex-start"
                            secondaryAction={
                                <MenuAction
                                    menu={getAdminMenu("viewDesignerInEntity")}
                                    item={view}
                                >
                                    <IconButton edge="end" aria-label="edit">
                                        <EditIcon />
                                    </IconButton>
                                </MenuAction>
                              }
                        >
                            <ListItemText
                                primary={
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <span>{view.label}</span>
                                        <Chip size="small" label={kind} variant="outlined" />
                                    </Box>
                                }
                                secondary={
                                    <React.Fragment>
                                        <Typography
                                            sx={{ display: 'inline' }}
                                            component="span"
                                            variant="body2"
                                            color="text.primary"
                                        >
                                            {view.description}
                                        </Typography>
                                    </React.Fragment>
                                }
                            />

                    </ListItem>
                    <Divider variant="inset" component="li" />
                 </React.Fragment>;
                })}
            </List>}


        </CardContent>
    </Card>
}
