/**
 * @file The sidecars of a managed app: helper containers the core runs next to it, like Gotenberg
 * for the pdf app or Samba for a file share. This file is the entry of the folder. It exports
 * everything the other folders use, so they import from here.
 *
 * What runs is always the consented block: the sidecars and volumes the operator agreed to at the
 * install or the update (`sidecars`/`volumes` on the record that travels). Redeploy, reconcile and
 * the swap of an update start them only from there, never from what an image says. Which optional
 * sidecars run is the choice of this installation (`sidecarsEnabled`), and the containers that run
 * are written down per host (`sidecarContainers`).
 *
 * Where to read:
 * - `sidecarBlock.ts`: the consented block and the choice of optional sidecars
 * - `sidecarNames.ts`: the network, the short names and the name checks
 * - `runSidecar.ts`: start one sidecar, its image and its labels
 * - `deployApp.ts`: run an app with its sidecars, and read what runs on the host
 * - `deployCandidate.ts`: the candidate of an update and its `-next` sidecars
 * - `sidecarRepair.ts`: bring back a missing sidecar, remove all at the uninstall
 * - `sidecarReport.ts`: what the system log gets about an optional sidecar
 */

export { sidecarBlockOfRecord, sidecarBlockOfInstallation, sameSidecarBlock, isSidecarEnabled, activeSidecars, pruneSidecarChoices, checkSidecarChoices, isOptionalSidecar, setSidecarChoices } from './sidecarBlock.js';
export type { ISidecarBlock } from './sidecarBlock.js';
export { sidecarAliases, containerNamesInUse, isNameInUse, assertSidecarNamesFree, ALIAS_CLASH_ADVICE, assertNoSidecarNamedLikeAlias, assertSidecarNamesFreeOf, sidecarShortNamesInUse } from './sidecarNames.js';
export { SIDECAR_FAILED_STATUS, sidecarFailedOnRecord, reportOptionalSidecar, reportSidecarRunsAgain } from './sidecarReport.js';
export type { IOptionalSidecarReport } from './sidecarReport.js';
export { SIDECAR_APP_LABEL, SIDECAR_NAME_LABEL, ensureSidecarImages } from './runSidecar.js';
export { sidecarEnvironment, appVolumeMounts, waitForRegistration, deployApp, deploymentOnHost } from './deployApp.js';
export type { IAppDeployment, IDeployOptions } from './deployApp.js';
export { deployCandidate, removeCandidateSidecars, removeFailedCandidate } from './deployCandidate.js';
export { ensureSidecarsPresent, removeSidecars } from './sidecarRepair.js';
