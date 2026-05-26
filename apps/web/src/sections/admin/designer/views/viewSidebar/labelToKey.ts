export function labelToKey(label: string): string {
    const cleaned = label.replace(/[^a-zA-Z0-9\s]/g, '').split(/\s+/).filter(Boolean);
    if (cleaned.length === 0) return '';
    return cleaned
        .map((w, i) => i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join('')
        .slice(0, 32);
}
