

export function getHidData(hid: string) {
    const [, bundle, entity] = hid.split(".")[0].split("__");

    return {bundle, entity};
}