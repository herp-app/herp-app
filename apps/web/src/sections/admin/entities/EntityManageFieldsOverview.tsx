import { IEntity } from "../../../components/forms/IForm"
import { Box, Button, Card, CardContent, CardHeader, Divider, IconButton, List, ListItem, ListItemText, Typography } from "@mui/material";
import T from "../../../components/translation/Translation";
import React, { useState } from "react";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import EditIcon from '@mui/icons-material/Edit';

type Props = {
    entity: IEntity
}

export default function EntityManageFieldsOverview(props: Props) {
    const {entity} = props;
    const [showDetails, setShowDetails] = useState(false);

    return <Card>
        <CardHeader
            title={<T>Fields</T>}
            subheader={<T>Fields can be added via a form</T>}
            titleTypographyProps={{
                variant: "h4",
                component: "h2",
            }}
            action={ <Button onClick={() => setShowDetails(show => !show)}>{showDetails ? <T>Hide Details</T> : <T>Show Details</T>}</Button> }
        />
        <CardContent>

            {Object.keys(entity.fields).length <= 0 &&<Box>
                <T>No fields where created yet</T>
            </Box>}

            {Object.keys(entity.fields).length > 0 && <List>
                {Object.entries(entity.fields).map(([fieldName, field]) => <React.Fragment key={fieldName}>
                    <ListItem
                        alignItems="flex-start"
                        secondaryAction={
                            <MenuAction
                                menu={getAdminMenu("formDesigner")}
                                item={field}
                            >
                                <IconButton edge="end" aria-label="edit">
                                    <EditIcon />
                                </IconButton>
                            </MenuAction>
                          }
                    >
                        <ListItemText
                            primary={field.label + (field.optional ? "" : "*")}
                            secondary={
                                <React.Fragment>
                                    <Typography
                                        sx={{ display: 'inline' }}
                                        component="span"
                                        variant="body2"
                                        color="text.primary"
                                    >
                                        <T>{field.fieldType}</T>
                                    </Typography>
                                    {showDetails && <>
                                        — 
                                         <T>Data key:</T> {fieldName}
                                         {field.unique ? <T>Unique</T> : " "}
                                         {field.defaultInputWidget ? <><T>Default Input Widget:</T> {field.defaultInputWidget?.label}</> : " "}
                                    </>}
                                    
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