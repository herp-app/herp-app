import type { IDisplay, IEntity } from "herp-types"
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

export default function EntityManageDisplaysOverview(props: Props) {
    const {entity} = props;
    const {data: displays, isLoading} = useConfiguration<{data: Array<IDisplay>; length: number}>(`/displays?filter={"_hid": "", "fields": {"entity": {"$eq": "${entity._hid.toString()}"}}}`);

    return <Card>
        <CardHeader
            title={<T>Displays</T>}
            subheader={<T>Manage all displays of this entity. Place fields read-only and arrange them in a layout.</T>}
            titleTypographyProps={{
                variant: "h4",
                component: "h2",
            }}
            action={
            <MenuAction
                menu={getAdminMenu("displayCreate")}
            >
                <Button>Add</Button>
            </MenuAction>
            }
        />
        <CardContent>

            {(!displays || displays.length <= 0) && !isLoading && <Box>
                <T>No displays where created yet</T>
            </Box>}

            {displays && <List>
                {displays.data.map(display => <React.Fragment key={display.name}>
                    <ListItem
                        alignItems="flex-start"
                        secondaryAction={
                            <MenuAction
                                menu={getAdminMenu("displayDesigner")}
                                item={display}
                            >
                                <IconButton edge="end" aria-label="edit">
                                    <EditIcon />
                                </IconButton>
                            </MenuAction>
                          }
                    >
                        <ListItemText
                            primary={display.label}
                            secondary={
                                <React.Fragment>
                                    <Typography
                                        sx={{ display: 'inline' }}
                                        component="span"
                                        variant="body2"
                                        color="text.primary"
                                    >
                                        {display.description}
                                    </Typography>
                                </React.Fragment>
                            }
                        />

                </ListItem>
                <Divider variant="inset" component="li" />
             </React.Fragment>)}
            </List>}


        </CardContent>
    </Card>
}
