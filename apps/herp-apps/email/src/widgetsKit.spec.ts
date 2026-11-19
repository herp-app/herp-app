import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * @file Spec that the e-mail app's widgets are built on herp-ui, the host's component kit: no
 * widget source imports MUI or Emotion any more, so the widgets look like the rest of herp and
 * the host can drop MUI from the shared modules once every app has moved.
 */

const WIDGETS = join(process.cwd(), 'src', 'widgets');

describe('e-mail widgets', () => {
    it('import neither MUI nor Emotion', () => {
        const offenders = readdirSync(WIDGETS)
            .filter((file) => /\.tsx?$/.test(file))
            .filter((file) => /from\s+["'](@mui\/|@emotion\/)/.test(readFileSync(join(WIDGETS, file), 'utf8')));
        expect(offenders).toEqual([]);
    });
});
