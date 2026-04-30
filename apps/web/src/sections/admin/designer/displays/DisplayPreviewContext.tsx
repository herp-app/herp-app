import type { IValues } from 'herp-types';
import { createContext, useContext } from 'react';

/** Holds the selected preview content so the canvas's `FieldPreview` can render real widget
 *  output. Undefined means no content selected — widgets render with `value=undefined`. */
export const DisplayPreviewValuesContext = createContext<IValues | undefined>(undefined);

export function useDisplayPreviewValues(): IValues | undefined {
    return useContext(DisplayPreviewValuesContext);
}
