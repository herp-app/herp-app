# Admin: apps

The admin pages for apps: the list of apps, the page of one app, and the install and update wizards.
Each file starts with an `@file` comment that says what it does. Spec files sit next to their file.

| Folder | What is in it | Start reading at |
| --- | --- | --- |
| `list/` | The list of all apps as table or cards (`appCardLayout.ts`, `AppListCells.tsx`), with the recommendations of the marketplace on top. | `AppsTableView.tsx` |
| `marketplace/` | The marketplace page (Apps → Marketplace) and its recommendations above the list: the apps herp.app offers as cards. Install adds the app from its image and opens the install wizard right away. The dashed card at the end opens the manual add from an image path (`AppAddManagedDialog.tsx`). Both adds share `useManagedProvisioning.ts` and `ProvisioningProgress.tsx`. | `AppMarketplace.tsx` |
| `manage/` | The page of one app: its layout, the general card, the tabs Info and Configuration, the tasks card (`AppManageTaskRunner.tsx`, one row is `AppManageTask.tsx`) and the wizard button in the header. | `AppManage.tsx`, then `appManageLayout.ts` |
| `manage/docs/` | The Documentation tab: the list of pages and the open page. | `AppManageDocs.tsx` |
| `manage/lifecycle/` | The lifecycle card. `AppManageLifecycle.tsx` puts its parts together: the container (`LifecycleContainer.tsx`), the public api row, the reapply button and the uninstall (`LifecycleUninstall.tsx` with `useUninstallRun.ts`). The dialogs for ports and sidecars share `useSaveOrRedeploy.ts` and `SaveOrRedeployButtons.tsx`. | `AppManageLifecycle.tsx` |
| `manage/containerLog/` | The Container log tab, its read hook and the merge of log lines. | `AppManageLogs.tsx` |
| `wizards/` | The install wizard, the update wizard of an app and of the core, and the parts they share: the frame (`WizardShell.tsx`), the end of a failed run, the version and review step of the update wizards, `useUpdateCheck.ts`, the review and the live progress. | `AppInstallWizard.tsx` |
| `wizards/review/` | The sections of the review, one component per section, and the pure helpers for the delivered configuration (`reviewConfiguration.ts`). `AppInstallReview.tsx` in `wizards/` puts them together. | `../AppInstallReview.tsx` |
| `shared/` | Parts used by more than one folder: health lamp and health poll, markdown, release notes and docs helpers, the sidecar choice form, the text of a failed request (`appErrors.ts`), the bundle of the forms built in code (`appFormBundle.ts`), and the react-query keys and poll intervals of an app. | `appQueries.ts` |

Rules for new files:

- A file that only one folder uses lives in that folder. It moves to `shared/` when a second folder needs it.
- Folders import from `shared/` and from folders below them. `shared/` imports from no other folder here.
- Pure helpers (`appPorts.ts`, `appLogs.ts`, …) have no React in them and get their own spec. Hooks (`useUninstallRun.ts`, `useUpdateCheck.ts`, …) get one too.
