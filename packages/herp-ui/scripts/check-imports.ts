import { existsSync, readdirSync, readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as Path from "path";
import ts from "typescript";

/**
 * @file Import guardrail of herp-ui (`pnpm --filter herp-ui check:imports`). Walks the sources of
 * apps/web, the herp apps and every package except herp-ui and reports
 * - every import of Base UI or React Aria Components: only herp-ui wraps them, so a later library
 *   swap stays inside the kit;
 * - every MUI or Emotion import inside a path of `MUI_FREE_PATHS`.
 * It also walks herp-ui's own `src/` and `gallery/` and reports every MUI or Emotion import there:
 * the kit replaces MUI, so it never depends on it.
 * Imports are read with TypeScript's pre-processor, so static imports, `export … from`, `import type`,
 * dynamic `import()` and `require()` count, while comments and strings do not. Exits with 1 and a
 * `file:line` list on violations, 0 otherwise. The rules of one file are `importViolations` (specs in
 * src/checkImports.spec.ts); `pnpm --filter herp-ui lint` runs this guard and the kit's CSS lint.
 */

/**
 * Repo-relative folders (or files) that finished the MUI sweep. Every `@mui/…` or `@emotion/…`
 * import below them is a violation, so MUI cannot creep back into an area once it has moved to
 * herp-ui. Add an area here in the same change that removes its last MUI import.
 */
export const MUI_FREE_PATHS: ReadonlyArray<string> = [
    "apps/web/src/components/dashboards",
    "apps/web/src/components/fields/inputWidgets/date",
    "apps/web/src/components/fields/inputWidgets/dateOnly",
    "apps/web/src/components/fields/inputWidgets/percentage",
    "apps/web/src/components/fields/displayWidgets/dateRange",
    "apps/web/src/components/fields/inputWidgets/dateRange",
    "apps/web/src/components/inbox",
    "apps/web/src/components/palette",
    "apps/web/src/components/recordInfo",
    "apps/web/src/components/serverAvailability",
    "apps/web/src/components/views/planner",
    "apps/web/src/components/views/time",
    "apps/web/src/components/views/calendar",
    "apps/web/src/components/views/cardList/ViewCardList.tsx",
    "apps/web/src/components/views/cardList/ViewCardListGrid.tsx",
    "apps/web/src/components/views/kanban/ViewKanban.tsx",
    "apps/web/src/components/views/kanban/ViewKanbanBoard.tsx",
    "apps/web/src/components/views/recordRail",
    "apps/web/src/components/views/table",
    "apps/web/src/components/views/viewFilter",
    "apps/web/src/components/views/viewSelection",
    "apps/web/src/components/views/window",
    "apps/web/src/components/views/writes",
    "apps/web/src/sections/admin/apps/marketplace",
    "apps/web/src/sections/admin/apps/list/AppsTableView.tsx",
    "apps/web/src/sections/admin/apps/manage/AppManage.tsx",
    "apps/web/src/sections/admin/apps/manage/features",
    "apps/web/src/sections/admin/apps/shared/AppRefusal.tsx",
    "apps/web/src/sections/admin/apps/shared/AppUserRoleGrantForm.tsx",
    "apps/web/src/sections/admin/apps/wizards/AppInstallProgress.tsx",
    "apps/web/src/sections/admin/apps/wizards/AppInstallReview.tsx",
    "apps/web/src/sections/admin/apps/wizards/AppInstallWizard.tsx",
    "apps/web/src/sections/admin/apps/wizards/AppUpdateWizard.tsx",
    "apps/web/src/sections/admin/dashboard/AdminWorkflowJobsCard.tsx",
    "apps/web/src/sections/admin/designer/workflows/trace/WorkflowRunsPanel.tsx",
    "apps/web/src/sections/admin/workflowRuns",
    "apps/web/src/sections/admin/apps/wizards/FeatureActivationWizard.tsx",
    "apps/web/src/sections/admin/apps/wizards/UpdateReviewStep.tsx",
    "apps/web/src/sections/admin/apps/wizards/WizardRunFailed.tsx",
    "apps/web/src/sections/admin/apps/wizards/review/ReviewAlsoActivates.tsx",
    "apps/web/src/sections/admin/apps/wizards/review/ReviewConfigurationTree.tsx",
    "apps/web/src/sections/admin/apps/wizards/review/ReviewFeatures.tsx",
    "apps/web/src/sections/admin/apps/wizards/review/ReviewMigrations.tsx",
    "apps/web/src/sections/admin/apps/wizards/review/ReviewRequirementLine.tsx",
    "apps/web/src/sections/admin/apps/wizards/review/ReviewRequirements.tsx",
    "apps/web/src/sections/admin/system/SystemCountersCard.tsx",
    "apps/web/src/sections/admin/designer/_shared/frame",
    "apps/web/src/sections/admin/designer/_shared/history",
    "apps/web/src/sections/admin/designer/_shared/palette",
    "apps/web/src/sections/admin/designer/_shared/panel",
    "apps/web/src/sections/admin/designer/_shared/toolbar",
    "apps/web/src/sections/admin/designer/_shared/field",
    "apps/web/src/sections/admin/designer/_shared/structure",
    "apps/web/src/sections/admin/designer/_shared/save",
    "apps/web/src/sections/admin/designer/_shared/widget",
    "apps/web/src/sections/admin/designer/menus",
    "apps/web/src/sections/admin/designer/_shared/list",
    "apps/web/src/sections/admin/designer/layouts",
    "apps/web/src/sections/admin/designer/views",
    "apps/web/src/sections/admin/designer/timelines",
    "apps/web/src/components/timeline",
];

/** Packages only herp-ui may import (the package itself and its subpaths). */
const KIT_ONLY_PACKAGES: ReadonlyArray<string> = ["@base-ui/react", "react-aria-components"];

const MUI_SCOPE = "@mui/";

/** herp-ui's own sources (repo-relative): the component code and the gallery that shows it. */
const KIT_ROOTS: ReadonlyArray<string> = ["packages/herp-ui/src", "packages/herp-ui/gallery"];

/** Scopes herp-ui itself must never import. */
const KIT_FORBIDDEN_SCOPES: ReadonlyArray<string> = [MUI_SCOPE, "@emotion/"];

const REPO_ROOT = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "../../..");

const SKIPPED_DIRECTORIES = new Set(["node_modules", "lib", "build"]);

const SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?)$/;

export interface Violation {
    file: string;
    line: number;
    specifier: string;
    reason: string;
}

/** Which rules apply to a file: herp-ui's own rule, or the consumer rules (plus `MUI_FREE_PATHS`). */
export type FileRules = { kit: true } | { kit: false; muiFree: boolean };

/** The consumer source roots: apps/web/src, apps/herp-apps/<app>/src, apps/herp-ee/<app>/src, packages/<pkg>/src but herp-ui. */
function sourceRoots(): string[] {
    const subfolderSources = (parent: string, skip: ReadonlyArray<string>): string[] => {
        const absolute = Path.join(REPO_ROOT, parent);
        if (!existsSync(absolute)) {
            return [];
        }
        return readdirSync(absolute, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && !skip.includes(entry.name))
            .map((entry) => `${parent}/${entry.name}/src`);
    };
    return ["apps/web/src", ...subfolderSources("apps/herp-apps", []), ...subfolderSources("apps/herp-ee", []), ...subfolderSources("packages", ["herp-ui"])]
        .filter((root) => existsSync(Path.join(REPO_ROOT, root)));
}

/** Every source file below `root` (repo-relative, posix), skipping dependency and build output. */
function sourceFiles(root: string): string[] {
    const files: string[] = [];
    const walk = (relative: string): void => {
        for (const entry of readdirSync(Path.join(REPO_ROOT, relative), { withFileTypes: true })) {
            const child = `${relative}/${entry.name}`;
            if (entry.isDirectory()) {
                if (!SKIPPED_DIRECTORIES.has(entry.name)) {
                    walk(child);
                }
            } else if (entry.isFile() && SOURCE_EXTENSION.test(entry.name)) {
                files.push(child);
            }
        }
    };
    walk(root);
    return files;
}

function isPackageOrSubpath(specifier: string, name: string): boolean {
    return specifier === name || specifier.startsWith(`${name}/`);
}

/** `apps/web/src/x/` and `./apps/web/src/x` both mean `apps/web/src/x`. */
function normalizePath(path: string): string {
    return path.replace(/^\.\//, "").replace(/\/+$/, "");
}

function isInside(file: string, path: string): boolean {
    const normalized = normalizePath(path);
    return file === normalized || file.startsWith(`${normalized}/`);
}

/** 1-based line of a character offset. */
function lineAt(text: string, offset: number): number {
    let line = 1;
    for (let index = 0; index < offset; index++) {
        if (text.charCodeAt(index) === 10) {
            line++;
        }
    }
    return line;
}

function checkFile(file: string, rules: FileRules): Violation[] {
    return importViolations(file, readFileSync(Path.join(REPO_ROOT, file), "utf8"), rules);
}

/** The forbidden imports of one file's source text under the given rules (pure, for the specs). */
export function importViolations(file: string, text: string, rules: FileRules): Violation[] {
    const { importedFiles } = ts.preProcessFile(text, true, true);
    const violations: Violation[] = [];
    for (const { fileName: specifier, pos } of importedFiles) {
        if (rules.kit) {
            if (KIT_FORBIDDEN_SCOPES.some((scope) => specifier.startsWith(scope))) {
                violations.push({ file, line: lineAt(text, pos), specifier, reason: "herp-ui never depends on MUI/Emotion" });
            }
            continue;
        }
        const kitPackage = KIT_ONLY_PACKAGES.find((name) => isPackageOrSubpath(specifier, name));
        if (kitPackage) {
            violations.push({ file, line: lineAt(text, pos), specifier, reason: `only herp-ui may import ${kitPackage}; use the herp-ui component` });
        } else if (rules.muiFree && KIT_FORBIDDEN_SCOPES.some((scope) => specifier.startsWith(scope))) {
            // Emotion is MUI's styling base: a MUI-free area takes neither.
            violations.push({ file, line: lineAt(text, pos), specifier, reason: "this area is MUI-free (MUI_FREE_PATHS); use herp-ui" });
        }
    }
    return violations;
}

/** MUI_FREE_PATHS entries that point nowhere would silently guard nothing. */
function invalidMuiFreePaths(): string[] {
    return MUI_FREE_PATHS.filter((path) => !existsSync(Path.join(REPO_ROOT, normalizePath(path))));
}

function main(): void {
    const invalid = invalidMuiFreePaths();
    if (invalid.length > 0) {
        console.error("check-imports: MUI_FREE_PATHS lists paths that do not exist:");
        for (const path of invalid) {
            console.error(`  ${path}`);
        }
        process.exit(1);
    }

    let fileCount = 0;
    const violations: Violation[] = [];
    for (const root of sourceRoots()) {
        for (const file of sourceFiles(root)) {
            fileCount++;
            const muiFree = MUI_FREE_PATHS.some((path) => isInside(file, path));
            violations.push(...checkFile(file, { kit: false, muiFree }));
        }
    }
    let kitFileCount = 0;
    for (const root of KIT_ROOTS.filter((kitRoot) => existsSync(Path.join(REPO_ROOT, kitRoot)))) {
        for (const file of sourceFiles(root)) {
            kitFileCount++;
            violations.push(...checkFile(file, { kit: true }));
        }
    }

    if (violations.length > 0) {
        console.error(`check-imports: ${violations.length} forbidden import(s):`);
        for (const { file, line, specifier, reason } of violations) {
            console.error(`  ${file}:${line}  "${specifier}" — ${reason}`);
        }
        process.exit(1);
    }
    console.log(`check-imports: OK — ${fileCount} files, no Base UI / React Aria outside herp-ui, ${MUI_FREE_PATHS.length} MUI-free path(s) clean; ${kitFileCount} herp-ui files without MUI / Emotion.`);
}

const invokedDirectly = process.argv[1] !== undefined && Path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
    main();
}
