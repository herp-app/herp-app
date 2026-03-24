import { useDataContextById } from '../../../../app/dataContext/DataContext';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import FormDesignerDataLoader from './FormDesignerDataLoader';

export default function FormDesigner() {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;

    if (!contentId) {
        return <LoadingConfiguration />;
    }

    return <FormDesignerDataLoader contentId={contentId} />;
}
