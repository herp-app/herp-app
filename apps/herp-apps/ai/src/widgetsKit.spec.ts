import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

/**
 * @file Spec that the AI app's chat parts are built on herp-ui, the host's component kit: no widget
 * source imports MUI or Emotion, so the chat looks like the rest of herp and the host can drop MUI
 * from the shared modules once every app has moved. The widget sources sit in folders below
 * src/widgets, so the walk goes down; spec files are left out. The chat widget on a conversation
 * record is gone: no source reads a conversation. The app builds one bundle, the panel of its
 * palette entry, as part of its build.
 */

const WIDGETS = join(process.cwd(), 'src', 'widgets');

/** Every widget source file below a folder, specs left out. */
function sourceFiles(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) return sourceFiles(path);
        return /\.tsx?$/.test(entry.name) && !/\.spec\./.test(entry.name) ? [path] : [];
    });
}

describe('AI widgets', () => {
    it('finds the widget sources', () => {
        expect(sourceFiles(WIDGETS).map((file) => relative(WIDGETS, file))).toContain(join('chat', 'ui.tsx'));
    });

    it('read no conversation record', () => {
        const offenders = sourceFiles(WIDGETS)
            .filter((file) => /aiConversation|conversationMessages|\/conversations/.test(readFileSync(file, 'utf8')))
            .map((file) => relative(WIDGETS, file));
        expect(offenders).toEqual([]);
    });

    it('build one bundle, the palette panel, with the app build', () => {
        const scripts = (JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
        const config = readFileSync(join(process.cwd(), 'vite.widgets.config.ts'), 'utf8');
        expect(existsSync(join(WIDGETS, 'chat', 'ChatWidget.tsx'))).toBe(false);
        expect(config).toContain('defineWidgetConfig');
        expect(config).toMatch(/entry:\s*\{\s*palette:\s*"src\/widgets\/palette\.tsx"\s*\}/);
        expect(scripts['build:widgets']).toBe('vite build -c vite.widgets.config.ts');
        expect(scripts.build).toBe('tsc -p tsconfig.json && pnpm run build:widgets');
    });

    it('export the panel and the widget API it was built for', () => {
        const entry = readFileSync(join(WIDGETS, 'palette.tsx'), 'utf8');
        expect(entry).toMatch(/export const widgetApiVersion = "1\.6\.0";/);
        expect(entry).toMatch(/export \{ default \} from "\.\/chat\/AssistantPanel\.js";/);
    });

    it('import neither MUI nor Emotion', () => {
        const offenders = sourceFiles(WIDGETS)
            .filter((file) => /from\s+["'](@mui\/|@emotion\/)/.test(readFileSync(file, 'utf8')))
            .map((file) => relative(WIDGETS, file));
        expect(offenders).toEqual([]);
    });
});
