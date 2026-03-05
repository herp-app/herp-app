import type { ILayout, ISchema } from "herp-types"
import type { ILayoutDesignerElements, OnPlace, OnReorder} from "./LayoutDesignerContext";
import type { LayoutDesignerActionRef } from "./LayoutDesignerAction";
import { LayoutDesignerProvider } from "./LayoutDesignerContext";
import { getNewLayout } from "./LayoutDataGenerator";
import LayoutDesignerRows from "./LayoutDesignerRows";
import useConfiguration from "../../../../utils/useConfiguration";
import LayoutDesignerAction from "./LayoutDesignerAction";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";

type DefaultLayoutMeta = Pick<ILayout, "bundle" | "name" | "label">;

type Props = {
    layout?: ILayout;
    elements?: ILayoutDesignerElements[];
    onPlace?: OnPlace;
    onChange?: (layout: ILayout) => void;
    actionRef?: React.Ref<LayoutDesignerActionRef>;
    defaultMeta: DefaultLayoutMeta;
    hideLayoutControls?: boolean;
    disableDrag?: boolean;
    onReorder?: OnReorder;
}

export default function LayoutDesigner(props: Props) {
    const {elements, onPlace, onChange, actionRef, defaultMeta, hideLayoutControls, disableDrag, onReorder} = props;
    const {data: layoutSchema} = useConfiguration<{schema: ISchema}>("/layouts/schema");
    const layout: ILayout = props.layout 
        ? props.layout
        : getNewLayout(defaultMeta);

    if (!layoutSchema) {
        return <LoadingConfiguration />
    }

    return <LayoutDesignerProvider
        layout={layout}
        elements={elements}
        onPlace={onPlace}
        onReorder={onReorder}
        disableDrag={disableDrag}
        hideLayoutControls={hideLayoutControls}
        schema={layoutSchema.schema}
    >
        <LayoutDesignerRows path={[]} disableAddRow={hideLayoutControls} />

        <LayoutDesignerAction defaultMeta={defaultMeta} ref={actionRef} onChange={onChange} />
        
    </LayoutDesignerProvider>

}





