import assert from "node:assert/strict";
import {getObservationsBranch} from "./observability-relay/api/branch-config.mjs";

assert.equal(getObservationsBranch({}),"observations");
assert.equal(getObservationsBranch({OBSERVATIONS_BRANCH:"observations"}),"observations");
assert.equal(getObservationsBranch({OBSERVATIONS_BRANCH:"observations-canary"}),"observations-canary");
assert.throws(()=>getObservationsBranch({OBSERVATIONS_BRANCH:"main"}),/cannot target protected code branch main/);
assert.throws(()=>getObservationsBranch({OBSERVATIONS_BRANCH:"MAIN"}),/cannot target protected code branch main/);
assert.throws(()=>getObservationsBranch({OBSERVATIONS_BRANCH:"../main"}),/valid dedicated branch name/);
assert.throws(()=>getObservationsBranch({OBSERVATIONS_BRANCH:"observations/child"}),/valid dedicated branch name/);
console.log("OBSERVABILITY_BRANCH_CONFIG_TEST=PASS");
