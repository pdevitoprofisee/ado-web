# App shell

Every page has a sidebar that collapses to icons and a 48px top bar with a breadcrumb. The sidebar holds the page links, the state of Prod, notifications, and an account menu. The inbox also has a Prod panel above its search box.

## Sub-features

- `shell-sidebar` collapses and expands, and remembers it. A window from 768px to 1023px starts as icons and keeps its own choice.
- `shell-sheet` is a modal sheet below 768px that closes after a navigation or on Escape.
- `shell-tooltips` names each item when only its icon shows.
- `shell-account` opens the shortcut sheet from the account menu.
- `shell-prod-panel` shows Prod on `/`, open or as one line, and remembers it.

## How to get to it (user POV)

- Choose the button named `Toggle the sidebar`, press `Ctrl+B` or `Cmd+B`, or click the edge of the sidebar.
- Choose `Collapse the Prod panel` or `Expand the Prod panel` on `/`.
- Choose `Account menu for <name>`, then `Keyboard shortcuts`.

## Driving it with drive.mjs

Run `drives/app-shell.mjs`. It drives all the recipes at 1440px, 800px and 390px, and sends no write.

Preconditions:

- The run uses the default keyring service `ado-web`.

- **Sidebar.** The landmark named `Main` holds the links. The trigger holds `aria-expanded`. Its state stays after a reload.
- **Panel.** The region named `Prod deploys` holds the state, `Live now`, three recent runs, and `all deploys`.
- **Sheet.** At 390px the trigger opens the dialog named `Navigation`.

## Gotchas

- The count and the name in the sidebar come from the inbox page's read. A page opened directly shows `Account` and no count until `/` has loaded.
- The sidebar animates its width. Wait before a screenshot.
- A tooltip opens only after the pointer has moved on the page.
