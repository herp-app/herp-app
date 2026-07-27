import type { IValues } from 'herp-types';

/** Strip a form's `_hid` carrier before handing values to the store. */
export function stripFormHid(values: IValues): Record<string, unknown> {
    const { _hid: _drop, ...rest } = values;
    return rest;
}
