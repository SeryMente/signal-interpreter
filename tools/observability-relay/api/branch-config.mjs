export function getObservationsBranch(env = process.env) {
  const configured = env && env.OBSERVATIONS_BRANCH;
  const branch = String(configured || "observations").trim();
  if (branch.toLowerCase() === "main") {
    throw new Error("OBSERVATIONS_BRANCH cannot target protected code branch main.");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(branch)
      || branch.includes("..")
      || branch.endsWith(".")
      || branch.endsWith(".lock")) {
    throw new Error("OBSERVATIONS_BRANCH must be a valid dedicated branch name.");
  }
  return branch;
}
