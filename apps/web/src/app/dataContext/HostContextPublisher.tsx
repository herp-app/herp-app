import type { ISchema, IValues } from 'herp-types';
import { useEffect, useMemo } from 'react';
import { hostContext } from 'herp-context';
import { usePublishContext } from './usePublishContext';

/**
 * Publishes a host's config-declared `contextSchema` as the `hostContext` data
 * context, so `{{context(hostContext:/<key>)}}` resolves and the designer pill
 * picker offers those paths.
 *
 * The schema is the host's `contextSchema`; the values are seeded from each
 * entry's `defaultValue` (config-default) — so a `duplicate: { defaultValue:
 * true }` resolves to `true` before any value channel (workflow/service) sets
 * it. A real producer overwrites these later. No-op when the host declares no
 * `contextSchema`. Mounted both in the designers (picker) and the runtime
 * section render (resolution + visibility).
 */
export function HostContextPublisher({ contextSchema }: { contextSchema?: ISchema }) {
    const { setContext, clear } = usePublishContext(hostContext);
    const hasSchema = !!contextSchema && Object.keys(contextSchema).length > 0;

    // Seed declared defaults as the initial hostContext values.
    const values = useMemo<IValues>(() => {
        const out: IValues = { _hid: '' };
        for (const [name, field] of Object.entries(contextSchema ?? {})) {
            const dv = (field as { defaultValue?: unknown } | undefined)?.defaultValue;
            if (dv !== undefined) (out as Record<string, unknown>)[name] = dv;
        }
        return out;
    }, [contextSchema]);

    useEffect(() => {
        if (!hasSchema) return;
        setContext(values, contextSchema as ISchema);
        return () => { queueMicrotask(clear); };
    }, [hasSchema, values, contextSchema]); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
}
