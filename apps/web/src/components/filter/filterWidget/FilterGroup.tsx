import { memo, useCallback, useMemo } from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Box, Button, IconButton, Typography } from "@mui/material";
import { ToggleGroup } from "herp-ui";
import { Add, Close } from "@mui/icons-material";
import { useFilterWidgetContext } from "./FilterWidgetContext";
import FilterGroupItem from "./FilterGroupItem";
import type { FilterGroup as FilterGroupType } from "./types";
import T, { useT } from "../../translation/Translation";

type Props = {
    group: FilterGroupType;
    isRoot?: boolean;
};

const FilterGroup = memo(function FilterGroup({group, isRoot}: Props) {
    const t = useT();
    const {dispatch} = useFilterWidgetContext();

    const {setNodeRef} = useDroppable({
        id: group.id,
        data: {type: "group", node: group},
    });

    const childIds = useMemo(() => group.children.map(c => c.id), [group.children]);

    const handleOperatorChange = useCallback((newOp: "and" | "or") => {
        dispatch({type: "SET_GROUP_OPERATOR", groupId: group.id, operator: newOp});
    }, [dispatch, group.id]);

    const handleAddCondition = useCallback(() => {
        dispatch({type: "ADD_CONDITION", groupId: group.id});
    }, [dispatch, group.id]);

    const handleAddGroup = useCallback(() => {
        dispatch({type: "ADD_GROUP", groupId: group.id});
    }, [dispatch, group.id]);

    const handleRemove = useCallback(() => {
        dispatch({type: "REMOVE_NODE", nodeId: group.id});
    }, [dispatch, group.id]);

    const borderColor = group.operator === "or" ? "warning.main" : "primary.main";

    return (
        <Box ref={setNodeRef} sx={{
            border: 1,
            borderColor: "divider",
            borderLeft: 3,
            borderLeftColor: borderColor,
            borderRadius: 1,
            p: 1.5,
            backgroundColor: isRoot ? "transparent" : "action.hover",
        }}>
            <Box sx={{display: "flex", alignItems: "center", gap: 1, mb: 1}}>
                <ToggleGroup<"and" | "or">
                    options={[{ value: "and", label: t("AND") }, { value: "or", label: t("OR") }]}
                    value={group.operator}
                    onValueChange={handleOperatorChange}
                    size="small"
                    aria-label={t("Operator")}
                />

                {!isRoot && (
                    <IconButton size="small" onClick={handleRemove} sx={{ml: "auto"}}>
                        <Typography fontSize={"small"}><T>Group</T></Typography> <Close fontSize="small" />
                    </IconButton>
                )}
            </Box>

            <SortableContext items={childIds} strategy={verticalListSortingStrategy}>
                <Box sx={{display: "flex", flexDirection: "column", gap: 1}}>
                    {group.children.map(child => (
                        <FilterGroupItem key={child.id} node={child} />
                    ))}
                </Box>
            </SortableContext>

            <Box sx={{display: "flex", gap: 1, mt: 1}}>
                <Button size="small" startIcon={<Add />} onClick={handleAddCondition} sx={{textTransform: "none"}}>
                    <T>Condition</T>
                </Button>
                <Button size="small" startIcon={<Add />} onClick={handleAddGroup} sx={{textTransform: "none"}}>
                    <T>Group</T>
                </Button>
            </Box>
        </Box>
    );
});

export default FilterGroup;
