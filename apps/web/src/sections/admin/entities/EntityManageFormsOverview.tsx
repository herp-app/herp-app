import { IEntity, IFormResponse } from "../../../components/forms/IForm"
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

export default function EntityManageFormsOverview(props: Props) {
    const {entity} = props;
    const {data: forms, isLoading} = useConfiguration<{data: Array<IFormResponse>; length: number}>(`/forms?filter={"entity": {"$eq": "${entity._hid.toString()}"}}`);

    return <Card>
        <CardHeader 
            title={<T>Forms</T>}
            subheader={<T>Manage all forms of this entity. Add or edit fields, change form layout or place other elements.</T>}
            titleTypographyProps={{
                variant: "h4",
                component: "h2",
            }}
            action={
            <MenuAction
                menu={getAdminMenu("formCreate")}
            >
                <Button>Add</Button>
            </MenuAction>
            }
        />
        <CardContent>

            {(!forms || forms.length <= 0) && !isLoading && <Box>
                <T>No forms where created yet</T>
            </Box>}

            {forms && <List>
                {forms.data.map(form => <React.Fragment key={form.name}>
                    <ListItem 
                        alignItems="flex-start"
                        secondaryAction={
                            <MenuAction
                                menu={getAdminMenu("formDesigner")}
                                item={form}
                            >
                                <IconButton edge="end" aria-label="edit">
                                    <EditIcon />
                                </IconButton>
                            </MenuAction>
                          }
                    >
                        <ListItemText
                            primary={form.label}
                            secondary={
                                <React.Fragment>
                                    <Typography
                                        sx={{ display: 'inline' }}
                                        component="span"
                                        variant="body2"
                                        color="text.primary"
                                    >
                                        {form.description}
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