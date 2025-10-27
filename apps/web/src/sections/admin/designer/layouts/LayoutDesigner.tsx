import type { ILayout, ISchema } from "herp-types"
import type { ILayoutDesignerElements, OnPlace} from "./LayoutDesignerContext";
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
}

export default function LayoutDesigner(props: Props) {
    const {elements, onPlace, onChange, actionRef, defaultMeta} = props;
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
        schema={layoutSchema.schema}
    >
        <LayoutDesignerRows path={[]} />

        <LayoutDesignerAction defaultMeta={defaultMeta} ref={actionRef} onChange={onChange} />
        
    </LayoutDesignerProvider>

}





