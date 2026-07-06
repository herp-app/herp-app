import type { IView, IViewCardList } from 'herp-types';
import { Stack, TextField } from '@mui/material';
import T from '../../../../../components/translation/Translation';
import { getHid } from '../../../../../utils/helper';
import DisplayChooser from '../../displays/DisplayChooser';

/**
 * Card-list bindings: the Display rendered on every card plus the fixed
 * grid column count. The display is chosen via the generic DisplayChooser
 * (select existing / create / edit in a modal); the column count is a plain
 * config number (no runtime override).
 */
export function CardListSidebar({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const cardList = view.viewType?.cardList;
    const entityHid = getHid(view.entity?._hid) || undefined;
    const entityBundle = getHid(view.entity?.bundle as never) || (view.bundle as string | undefined);

    if (!cardList) return null;

    const columnsCount = typeof cardList.columnsCount === 'number' ? cardList.columnsCount : 4;

    const setField = <K extends keyof IViewCardList>(key: K, value: IViewCardList[K]) => {
        onViewTypeChange({
            ...view.viewType,
            cardList: {
                ...cardList,
                [key]: value,
            },
        });
    };

    return (
        <Stack spacing={2}>
            <DisplayChooser
                value={cardList.display as never}
                onChange={(hid) => setField('display', hid as unknown as IViewCardList['display'])}
                entityHid={entityHid}
                bundle={entityBundle}
                label={<T>Card display</T>}
                helperText={<T>The display rendered inside each card.</T>}
            />
            <TextField
                type="number"
                size="small"
                sx={{ maxWidth: 220 }}
                label={<T>Columns</T> as unknown as string}
                value={columnsCount}
                onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    setField('columnsCount', (Number.isFinite(n) && n > 0 ? n : 1));
                }}
                inputProps={{ min: 1, max: 8 }}
                helperText={<T>Number of columns in the card grid.</T>}
            />
        </Stack>
    );
}
