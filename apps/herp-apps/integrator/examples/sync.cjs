// Example custom value functions referenced from YAML transformers via
// `valueFnc:`. Each function is called as `fn(value, secondArg, report)` where
// the second argument depends on the calling transformer (see the main Readme)
// and `report` — only provided by `customFunction` — is the per-row run-report
// sink (may be undefined; the current table/row are already bound).
//
// Unknown function names produce a single console warning at first use; the
// value is then passed through unchanged.

module.exports = {
    // Convert a percentage stored as a number (e.g. 19) to a 1.19 multiplier.
    taxToHerp: (value) => 1 + Number(value) / 100,

    // …and back.
    taxToExternal: (value) => Math.round((value - 1) * 100),

    // Normalise external usernames. An explicit rename handles a system
    // account that was renamed in hERP but not in the source database.
    usernameToHerp: (value) => {
        if (!value) return value;
        if (value === "LEGACY_USER") return "modern.user";
        return String(value).toLowerCase();
    },

    // Derive an order status from helper columns of the same row.
    // Used by examples/orders.status.yml via `customFunction`.
    orderStatusMapping: (_value, row) => {
        if (row?.HAS_INVOICE)       return "done";
        if (row?.HAS_DELIVERY_NOTE) return "in-delivery";
        if (row?.IN_PRODUCTION)     return "in-production";
        return "created";
    },

    // Add a custom row to the per-run report CSV for suspicious values.
    // Used by examples/report-demo.yml via `customFunction`.
    auditCountry: (value, _row, report) => {
        if (value && value !== "DE" && value !== "AT" && value !== "CH") {
            report?.add({
                kind: "custom",
                field: "country",
                value,
                message: "unexpected country code",
            });
        }
        return value;
    },
};
