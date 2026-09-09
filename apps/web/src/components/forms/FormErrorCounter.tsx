import { useAtomValue } from 'jotai';
import Chip from '@mui/material/Chip';
import { layoutFormInfoAtom } from '../layout/LayoutFormInfoContext';
import { useFormErrorCount } from './formContext/FormContext';

/** Per-container error indicator. Mounted once via `layoutElementMetaAtom`, then re-instantiated by
 *  each layout container that renders `meta.badge`. Each instance reads the locally-scoped
 *  `layoutFormInfoAtom` to learn its own container's child paths and subscribes to the error
 *  count of exactly those fields. Returns null when there are no errors so the layout shows no chip. */
export default function FormErrorCounter() {
    const { childrenFieldPath } = useAtomValue(layoutFormInfoAtom);
    const errors = useFormErrorCount(childrenFieldPath);
    if (errors === 0) return null;
    return <Chip label={errors} size="small" color="error" sx={{ ml: 2 }} />;
}
