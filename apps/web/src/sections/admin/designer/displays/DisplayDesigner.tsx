import { useDataContextById } from '../../../../app/dataContext/DataContext';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import DisplayDesignerDataLoader from './DisplayDesignerDataLoader';

export default function DisplayDesigner() {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;

    if (!contentId) {
        return <LoadingConfiguration />;
    }

    return <DisplayDesignerDataLoader contentId={contentId} />;
}
