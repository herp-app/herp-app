import ElementPlacerLeftSidebar from '../element-placer/ElementPlacerLeftSidebar';
import FieldsPanel from './sidebar/FieldsPanel';
import LayoutPanel from './sidebar/LayoutPanel';

export default function FormDesignerLeftSidebar({ onOpenLayoutChooser }: { onOpenLayoutChooser?: () => void }) {
    return (
        <ElementPlacerLeftSidebar
            title="Form Designer"
            elementsTabLabel="Elements"
            layoutTabLabel="Layout"
            renderElementsTab={() => <FieldsPanel />}
            renderLayoutTab={() => <LayoutPanel onOpenLayoutChooser={onOpenLayoutChooser} />}
        />
    );
}
