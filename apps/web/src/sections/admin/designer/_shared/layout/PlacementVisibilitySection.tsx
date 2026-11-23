import type { IEntity } from 'herp-types';
import { Text } from "herp-ui";
import { Box } from '@mui/material';
import { useMemo } from 'react';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { isHidOrTempId } from '../../../../../utils/helper';
import useBundleDirectory from '../../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../../utils/bundleDirectory';
import { useElementPlacerStateOptional } from './ElementPlacer';
import { useLayoutEntity } from './LayoutEntityContext';
import { DefaultFilterSetting } from '../DefaultFilterSetting';
import type { PlacedField } from './placedField';
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file "Visibility" editor of a single placement: an inline condition over the host content type.
 * The type carries the bundle name of the host entity.
 */

/**
 * "Visibility" editor for a single placement (`mapping.condition`). Shared by
 * the placement sidebar and `FieldEdit` (field placements). Stores an inline
 * condition on the placement via `PLACED_UPDATE`; an empty filter clears it
 * (always visible). Renders nothing without a placer or a host content type.
 */
export function PlacementVisibilitySection({ placementId }: { placementId?: string }) {
    const placer = useElementPlacerStateOptional<PlacedField>();
    const { entityHid, contentType: fixedContentType } = useLayoutEntity();
    const { data: entity } = useConfiguration<IEntity>(
        !fixedContentType && entityHid && isHidOrTempId(entityHid) ? `/entities/${entityHid}` : undefined,
    );
    // The entity keeps its bundle as a hid. The type needs the bundle name, so there is no
    // type while the bundle list loads or when the list does not know the bundle.
    const { strictNameOf } = useBundleDirectory();
    const contentType = useMemo<string | undefined>(
        () => fixedContentType || entityContentTypeOf(entity, strictNameOf),
        [fixedContentType, entity, strictNameOf],
    );

    const placement = placementId
        ? placer?.state.elements.find((e) => e.id === placementId)
        : undefined;

    if (!placer || !contentType || !placementId || !placement) return null;

    const onChange = (filterJson: string) => {
        const current = placer.state.elements.find((e) => e.id === placementId)?.condition;
        placer.dispatch({
            type: 'PLACED_UPDATE',
            id: placementId,
            data: {
                condition: filterJson
                    ? { filter: filterJson, ...(current?.source ? { source: current.source } : {}) }
                    : undefined,
            } as Partial<PlacedField>,
        });
    };

    return (
        <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1, mt: 1 }}>
            <Text className={u.px05} variant="subtitle2"><T>Visibility</T></Text>
            <Text className={`${u.px05} ${u.pb05} ${u.block}`} variant="caption" color="muted">
                <T>Show this element only when the condition matches. Leave empty to always show.</T>
            </Text>
            <DefaultFilterSetting contentType={contentType} value={placement.condition?.filter ?? ''} onChange={onChange} contextFields />
        </Box>
    );
}
