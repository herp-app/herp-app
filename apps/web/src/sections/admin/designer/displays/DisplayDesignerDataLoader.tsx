import type { IDisplay, IEntity, ILayout } from 'herp-types';
import { useCallback, useState } from 'react';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { queryClient } from '../../../../Initializer';
import DisplayDesignerComponent, { type FieldDefaultWidgetEdits } from './DisplayDesignerComponent';
import useDisplayDesignerSave from './useDisplayDesignerSave';

/** Page-level wrapper: fetches the display + the layouts list (for the template chooser),
 *  hands them to `DisplayDesignerComponent`, and wires `onSubmit` to the REST save hook.
 *  Re-keys the editor on save so saved values reload (clearing pending widget edits). */
export default function DisplayDesignerDataLoader({ contentId }: { contentId: string }) {
    const [reloadKey, setReloadKey] = useState(0);
    const { data: display } = useConfiguration<IDisplay>(`/displays/${contentId}`);
    const { data: allLayouts } = useConfiguration<ILayout[]>('/layouts');
    const entityHid = display?.entity?._hid?.toString();
    const { save } = useDisplayDesignerSave(() => {
        // Invalidate display + entity (entity is also returned populated, and field saves change it).
        queryClient.invalidateQueries({ queryKey: [`/displays/${contentId}`] });
        if (entityHid) queryClient.invalidateQueries({ queryKey: [`/entities/${entityHid}`] });
        setReloadKey(k => k + 1);
    });

    const handleSubmit = useCallback((next: IDisplay, fieldEdits: FieldDefaultWidgetEdits) => {
        save(next, fieldEdits, display?.entity as IEntity | undefined);
    }, [save, display?.entity]);

    if (!display || !display.entity || !allLayouts) {
        return <LoadingConfiguration />;
    }

    return (
        <DisplayDesignerComponent
            key={reloadKey}
            initialValues={display}
            entity={display.entity}
            bundle={display.bundle}
            layouts={allLayouts}
            onSubmit={handleSubmit}
        />
    );
}
