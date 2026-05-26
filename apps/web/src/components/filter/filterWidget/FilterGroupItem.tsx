import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Box } from "@mui/system";
import { isFilterGroup, type FilterNode } from "./types";
import FilterConditionRow from "./FilterConditionRow";
import FilterGroup from "./FilterGroup";

type Props = {
    node: FilterNode;
    isRoot?: boolean;
};

export default function FilterGroupItem({node, isRoot}: Props) {
    const {attributes, listeners, setNodeRef, transform, transition, isDragging} = useSortable({
        id: node.id,
        data: {type: node.type, node},
    });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
    };

    return (
        <Box ref={setNodeRef} style={style} {...attributes}>
            {isFilterGroup(node) ? (
                <FilterGroup group={node} />
            ) : (
                <FilterConditionRow
                    condition={node}
                    dragHandleProps={listeners}
                />
            )}
        </Box>
    );
}
