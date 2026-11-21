import type { IApp, IAppTask } from "herp-types";
import { Fragment, useMemo } from "react";
import { Card, CardContent, CardHeader, Divider, List } from "@mui/material";
import T from "../../../../components/translation/Translation";
import AppManageTask from "./AppManageTask";

/**
 * @file The tasks card on the page of one app: the list of the tasks the app offers. Each row
 * is an AppManageTask.
 */

/** The tasks among the endpoints of the app. */
const tasksOf = (app: IApp): Array<IAppTask> =>
    (app.endpoints ?? [])
        .map((endpoint) => endpoint.task)
        .filter((task): task is IAppTask => Boolean(task));

export default function AppManageTaskRunner({ app }: { app: IApp }) {
    const tasks = useMemo(() => tasksOf(app), [app]);

    return (
        <Card>
            <CardHeader
                title={<T>Tasks</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
            />
            <CardContent>
                {tasks.length === 0 && <>No tasks available</>}
                {tasks.length > 0 && (
                    <List>
                        {tasks.map((task) => (
                            <Fragment key={task.name}>
                                <AppManageTask task={task} app={app} />
                                <Divider />
                            </Fragment>
                        ))}
                    </List>
                )}
            </CardContent>
        </Card>
    );
}
