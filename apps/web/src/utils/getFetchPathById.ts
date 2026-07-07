export default function getFetchPathById(id: string): string {

    if (id.startsWith("Entity")) {
        return `/entities`;
    }
    if (id.startsWith("Bundle")) {
        return `/bundles`;
    }
    if (id.startsWith("View")) {
        return `/views`;
    }
    if (id.startsWith("Form")) {
        return `/forms`;
    }
    if (id.startsWith("AssetType")) {
        return `/asset-types`;
    }

    if (id.startsWith("Content__")) {
        const referenceType = id.split("__");
        return referenceType[0] === "Content"  && referenceType.length === 3 ? `/content/${referenceType[1]}/${referenceType[2]}` : id.toLowerCase() + "s";
    }

    return "/" + id.toLowerCase() + "s"; // auto add plural
}