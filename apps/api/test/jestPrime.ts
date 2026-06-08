// Module-graph priming anchor, run via jest `setupFiles` before every spec.
//
// jest's strict ESM loader trips over a circular import between the Schema
// base class and the field barrel (`src/system/fields/fields/index`, pulled
// in by Schema.ts for `getFieldInstance`). When a spec's first import reaches
// a Schema subclass while Schema.ts is mid-evaluation, the subclass's
// `class X extends Schema` hits a temporal-dead-zone:
//   "Cannot access 'Schema' before initialization".
//
// Production (tsx/native ESM) resolves the cycle fine; this only bites jest.
// Importing TestSetup here forces the whole system graph to evaluate in the
// same known-good order the passing suites rely on, so by the time a spec
// evaluates a Schema subclass the base class is already fully initialized.
import "./TestSetup.js";
