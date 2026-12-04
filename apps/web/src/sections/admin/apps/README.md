# Admin: apps

The admin pages for apps: the list of apps, the page of one app, the install and update wizards, and the wizard that switches on features.
Each file starts with an `@file` comment that says what it does. Spec files sit next to their file.

| Folder | What is in it | Start reading at |
| --- | --- | --- |
| `list/` | The list of all apps as table or cards (`appCardLayout.ts`, `AppListCells.tsx`) and the dialog that adds an app herp runs itself. | `AppsTableView.tsx` |
| `manage/` | The page of one app: its layout, the general card, the tabs Info and Configuration, the tasks card (`AppManageTaskRunner.tsx`, one row is `AppManageTask.tsx`) and the wizard button in the header. The tab bar is Info, Features, Documentation, Configuration and Container log, each tab only when it applies. Features, Documentation and Container log have their own folders. | `AppManage.tsx`, then `appManageLayout.ts` |
| `manage/docs/` | The Documentation tab: the list of pages and the open page. | `AppManageDocs.tsx` |
| `manage/lifecycle/` | The lifecycle card. `AppManageLifecycle.tsx` puts its parts together: the container (`LifecycleContainer.tsx`), the public api row, the reapply button and the uninstall (`LifecycleUninstall.tsx` with `useUninstallRun.ts`). The dialogs for ports and sidecars share `useSaveOrRedeploy.ts` and `SaveOrRedeployButtons.tsx`. | `AppManageLifecycle.tsx` |
| `manage/containerLog/` | The Container log tab, its read hook and the merge of log lines. | `AppManageLogs.tsx` |
| `manage/features/` | The Features tab, right after Info. It is there only for an installed app whose package has features (`hasFeatures` on the record). The page reads the review of the features, so it knows whether the tab is there before it is opened. The tab lists every feature with its state and opens `FeatureActivationWizard.tsx`, which it keeps mounted while the dialog is open. A viewer who may not install apps sees no tab. Any other refusal shows why in the tab, without the button. | `AppManageFeatures.tsx` |
| `wizards/` | The install wizard, the update wizard of an app and of the core, the wizard that switches on features of an installed app (`FeatureActivationWizard.tsx`), and the parts they share: the frame (`WizardShell.tsx`), the end of a failed run (`WizardRunFailed.tsx`), the version and review step of the update wizards, `useUpdateCheck.ts`, the review and the live progress of a run (`AppInstallProgress.tsx`, also shown by the uninstall). | `AppInstallWizard.tsx` |
| `wizards/review/` | The sections of the review, one component per section, and the pure helpers for the delivered configuration (`reviewConfiguration.ts`). `AppInstallReview.tsx` in `wizards/` puts them together. The Features section (`ReviewFeatures.tsx`, one checkbox per feature) is not part of it: the three wizards show it above the review. One `requires` entry is one line (`ReviewRequirementLine.tsx`), used by the Features section, the requirements of the cores (`ReviewRequirements.tsx`) and the Features tab. `ReviewAlsoActivates.tsx` shows what a run switches on in other apps. | `../AppInstallReview.tsx` |
| `shared/` | Parts used by more than one folder: health lamp and health poll, markdown, release notes and docs helpers, the sidecar choice form, the text of a failed request (`appErrors.ts`) and the alert of a refused review or run (`AppRefusal.tsx`), the bundle of the forms built in code (`appFormBundle.ts`), and the react-query keys and poll intervals of an app. It also holds the review read of the wizards and the Features tab, one read per choice of features (`useAppReview.ts`), the pure helpers of that choice and the state chip of a feature (`appFeatures.ts`), and the names of units and apps read from a review (`appReviewLabels.ts`). | `appQueries.ts` |

Rules for new files:

- A file that only one folder uses lives in that folder. It moves to `shared/` when a second folder needs it.
- Folders import from `shared/` and from folders below them. `shared/` imports from no other folder here. The one exception is the page of an app: it opens the wizards, so `manage/` imports from `wizards/`, the Features tab also the requirement line of the review (`ReviewRequirementLine.tsx`).
- Pure helpers (`appPorts.ts`, `appLogs.ts`, …) have no React in them and get their own spec. Hooks (`useUninstallRun.ts`, `useUpdateCheck.ts`, …) get one too.
