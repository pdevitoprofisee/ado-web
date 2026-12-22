# Deploys

The deploys view at `/deploys` shows the `formation-deploy` pipeline for Prod and Dev: the live build, what comes next, what failed and why, and a list of recent runs. It can retry the failed stage of the newest run, cancel a run, and start a deploy of `main`.

## Sub-features

- `deploys-tiles` shows one tile for each environment that exists or has a live build, with `Live now` and `Up next`.
- `deploys-missing` is one line that names the Azure DevOps environment to create.
- `deploys-blocked` marks a run that waits for an approval, with a link to Azure DevOps and `Cancel it`. There is no approval control in the app.
- `deploys-list` lists recent runs. A row opens to its error, plan, steps and actions.
- `deploys-filters` filters by status and by environment, and keeps both in the URL.
- `deploys-actions` confirms `Retry failed stage`, `Cancel run` and `Run deploy` in a dialog that names the effect.

## How to get to it (user POV)

- Choose `Deploys` or its `Prod` row in the sidebar.
- On `/`, choose `all deploys` in the Prod panel.
- Open `/deploys`. `?env=Dev` and `?status=failed` preset the filters.

## Driving it with drive.mjs

Run `drives/deploys.mjs`. It drives all the recipes below and sends no write.

Preconditions:

- The run uses the default keyring service `ado-web`.

- **Load.** Wait for the region named `Prod`. The region named `Deploys` (match exactly) holds the list, one `data-run-id` per row.
- **Filters.** The group `Environment` has the buttons `Prod` and `Dev`, with `Prod` pressed. The group `Status` has `All`, `Active`, `Deployed`, `Failed` and `Canceled`, each with a count. The defaults are not in the URL.
- **Row.** Click the button of a row. It holds `aria-expanded="true"`.
- **Confirmations.** Click `Run deploy`, `Retry failed stage`, `Cancel run` or `Cancel it`. A dialog opens. Close it with `Go back`.
- **Side effects.** `evidence/writes.jsonl` is absent or holds no `POST`, `PATCH`, `PUT` or `DELETE`.

## Gotchas

- CAUTION: Never press the confirm button of a dialog (`Deploy main to Prod`, `Retry stage`, `Cancel the run`). Each one changes production.
- The rows depend on live pipeline data. A state such as a running deploy can be absent. The drive notes each button that it could not find as `SKIPPED`.
- The first load reads the timeline and the logs of each recent run, so it can take some tens of seconds. Later polls read only runs that are not finished.
- A commit subject can hold words such as "approve", and each row is a button. Match a control name from its start.
