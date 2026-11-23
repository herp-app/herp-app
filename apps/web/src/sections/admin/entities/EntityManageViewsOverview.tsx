import type { IEntity, IView } from "herp-types";
import { Button } from "herp-ui";
import { Box, Chip } from "@mui/material";
import TableChartOutlinedIcon from "@mui/icons-material/TableChartOutlined";
import useConfiguration from "../../../utils/useConfiguration";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import EntityResourceOverviewCard, { entityResourceFilterPath } from "./EntityResourceOverviewCard";
import { getHid } from "../../../utils/helper";

/**
 * @file Per-entity card listing the entity's Views with their view type.
 */

type Props = {
    entity: IEntity;
}

const viewKind = (view: IView): string =>
    view.viewType?.table ? "Table"
        : view.viewType?.kanban ? "Kanban"
            : view.viewType?.cardList ? "Card List"
                : view.viewType?.listDetail ? "List and detail"
                    : "—";

export default function EntityManageViewsOverview({ entity }: Props) {
    const { data, isLoading } = useConfiguration<{ data: Array<IView>; length: number }>(
        entityResourceFilterPath("views", "entity", getHid(entity._hid)),
    );

    return <EntityResourceOverviewCard<IView>
        title="Views"
        subheader="Manage all views of this entity. Configure tables, kanban boards and the data they expose."
        icon={<TableChartOutlinedIcon />}
        items={data?.data ?? []}
        isLoading={isLoading}
        emptyText="No views were created yet"
        getKey={(v) => v.name}
        getPrimary={(v) => (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <span>{v.label}</span>
                <Chip size="small" label={viewKind(v)} variant="outlined" />
            </Box>
        )}
        getSecondary={(v) => v.description}
        editMenu="viewDesignerInEntity"
        headerAction={<MenuAction menu={getAdminMenu("viewCreateInEntity")}><Button>Add</Button></MenuAction>}
    />;
}
