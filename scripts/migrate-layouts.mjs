/**
 * Migrate old Layout YAML files to Layout2 format.
 *
 * Old format: rows → columns (with size, component wrappers) → content (region | rows)
 * New format: root region → elements (slot, region, fieldset, collapse, fixToTop, tabs, heading)
 *
 * Strategy:
 * - The root is a "stack" region containing elements.
 * - Each old "row" becomes elements in the root (or a grid region if it has multiple columns with sizes).
 * - Column wrappers (fieldset, fixToTop) become layout2 elements wrapping their content.
 * - Region names become slot IDs.
 * - _hid: Layout.xxx → Layout2.xxx
 * - type: layout → layout2
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { createRequire } from 'module';
const require = createRequire(new URL('../apps/api/', import.meta.url).href);
const jsYaml = require('js-yaml');

const CONFIG_DIR = new URL('../apps/api/configurations', import.meta.url).pathname;

let idCounter = 0;
function nextId(prefix) {
    return `${prefix}-${++idCounter}`;
}

// ── Convert old layout tree to Layout2 region tree ────────────────────

function convertContent(content) {
    if (!content) return [];

    if (content.region) {
        // Leaf: a named region → becomes a slot
        return [{ slot: { id: content.region.name } }];
    }

    if (content.rows) {
        // Nested rows
        const elements = [];
        for (const row of content.rows) {
            elements.push(...convertRow(row));
        }
        return elements;
    }

    return [];
}

function convertColumn(column) {
    // A column may have a component wrapper (fieldset, fixToTop)
    const innerElements = convertContent(column.content);

    if (column.component?.fieldset) {
        const label = column.component.fieldset.label || 'Fieldset';
        const collapsed = column.component.fieldset.collapsed;
        if (collapsed !== undefined && collapsed !== false) {
            // Use collapse element
            return [{
                collapse: {
                    id: nextId('collapse'),
                    props: {
                        title: label,
                        defaultOpen: !collapsed,
                        region: {
                            id: nextId('region'),
                            layout: 'stack',
                            gap: 'sm',
                            elements: innerElements,
                        },
                    },
                },
            }];
        }
        // Use fieldset element
        return [{
            fieldset: {
                id: nextId('fieldset'),
                props: {
                    label,
                    region: {
                        id: nextId('region'),
                        layout: 'stack',
                        gap: 'sm',
                        elements: innerElements,
                    },
                },
            },
        }];
    }

    if (column.component?.fixToTop) {
        return [{
            fixToTop: {
                id: nextId('fixToTop'),
                props: {
                    region: {
                        id: nextId('region'),
                        layout: 'stack',
                        gap: 'sm',
                        elements: innerElements,
                    },
                },
            },
        }];
    }

    // No wrapper — return inner elements directly
    return innerElements;
}

function convertRow(row) {
    if (row.component?.tabs) {
        // Tabs row: each column becomes a tab
        const tabs = row.component.tabs;
        const tabItems = tabs.tabItems || [];
        const tabElements = tabItems.map((label, idx) => {
            const col = row.columns?.[idx];
            const innerElements = col ? convertColumn(col) : [];
            return {
                id: nextId('tab'),
                label,
                region: {
                    id: nextId('region'),
                    layout: 'stack',
                    gap: 'sm',
                    elements: innerElements,
                },
            };
        });

        return [{
            tabs: {
                id: nextId('tabs'),
                props: {
                    defaultTab: tabElements[0]?.id,
                    tabs: tabElements,
                },
            },
        }];
    }

    const columns = row.columns || [];

    if (columns.length === 1 && (columns[0].size === 12 || !columns[0].size)) {
        // Single full-width column → flatten
        return convertColumn(columns[0]);
    }

    if (columns.length > 1) {
        // Multiple columns → grid region
        const gridColumns = columns.map(col => ({ span: col.size || 6 }));
        const gridElements = [];
        for (const col of columns) {
            const colElements = convertColumn(col);
            // Each column in the grid gets wrapped in a region if it has multiple elements
            if (colElements.length === 1) {
                gridElements.push(colElements[0]);
            } else if (colElements.length > 1) {
                gridElements.push({
                    region: {
                        id: nextId('region'),
                        layout: 'stack',
                        gap: 'sm',
                        elements: colElements,
                    },
                });
            } else {
                // Empty column — push empty slot as placeholder
                gridElements.push({ slot: { id: nextId('empty') } });
            }
        }

        return [{
            region: {
                id: nextId('region'),
                layout: 'grid',
                columns: gridColumns,
                gap: 'md',
                elements: gridElements,
            },
        }];
    }

    // Single column without size
    if (columns.length === 1) {
        return convertColumn(columns[0]);
    }

    return [];
}

function convertLayout(oldLayout) {
    idCounter = 0; // reset per layout

    const elements = [];
    for (const row of (oldLayout.rows || [])) {
        elements.push(...convertRow(row));
    }

    return {
        _hid: oldLayout._hid.replace('Layout.', 'Layout2.'),
        type: 'layout2',
        bundle: oldLayout.bundle,
        name: oldLayout.name,
        label: oldLayout.label,
        root: {
            id: 'root',
            layout: 'stack',
            gap: 'md',
            elements,
        },
    };
}

// ── Find and process all layout files ─────────────────────────────────

function findFiles(dir, pattern) {
    const results = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const stat = statSync(full);
        if (stat.isDirectory()) {
            results.push(...findFiles(full, pattern));
        } else if (pattern.test(entry)) {
            results.push(full);
        }
    }
    return results;
}

// Process layout files
const layoutFiles = findFiles(CONFIG_DIR, /\.layout\.yml$/);
console.log(`Found ${layoutFiles.length} layout files`);

for (const file of layoutFiles) {
    const content = readFileSync(file, 'utf8');
    const doc = jsYaml.load(content);

    if (!doc || doc.type !== 'layout' || !doc._hid?.startsWith('Layout.')) {
        console.log(`  SKIP (not old layout): ${relative(CONFIG_DIR, file)}`);
        continue;
    }

    const converted = convertLayout(doc);
    const yamlStr = jsYaml.dump(converted, { lineWidth: -1 });
    // Write new file alongside old one: foo.layout.yml → foo.layout2.yml
    const newFile = file.replace(/\.layout\.yml$/, '.layout2.yml');
    writeFileSync(newFile, yamlStr);
    console.log(`  CONVERTED: ${relative(CONFIG_DIR, file)} → ${relative(CONFIG_DIR, newFile)}`);
}

console.log(`\nDone. Converted ${layoutFiles.length} layouts (old files kept).`);
