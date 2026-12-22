# Backlog

Ideas, not a schedule. Within each section, the most useful items come first.

## To verify

Built, but not yet confirmed in real use.

- [ ] Extra folders reach a session opened in the desktop app (`additionalDirectories` in the workspace's `.claude/settings.local.json`).
- [ ] Sending in a terminal with the real `claude` command.
- [ ] On a Mac: hotkey, tray icon, drag and drop, pasting images, opening in desktop, opening in Terminal, starting at login.
- [ ] Opening a workspace in Cowork with a prompt, attachments and extra folders.
- [ ] On a Mac: sending in the background, notifications and opening the session in the desktop app.
- [ ] On Windows: that notifications look right and open the session when clicked by hand.
- [ ] On Windows: "Start when the computer starts" after a real restart.
- [ ] Two sessions open in the same workspace with different profiles. In the desktop app and in the background, the second launch rewrites the folders in `.claude/settings.local.json`, and it isn't known whether the first session notices.
- [ ] Opening the workspace folder in File Explorer and PowerShell, and on a Mac in Finder and Terminal.

## New features

- [ ] **Fewer questions about extra folders in the desktop app.** On a Mac, opening a workspace with extra folders first shows "Another app attached <folder>" with a Continue button, and later "Allow Claude to use this folder". Find out whether either can be avoided, for example with `permissions.allow` rules next to `additionalDirectories`, or by passing the folders another way. The first is likely the app's own safety check.
- [ ] **Terminal launch options.** Choose the permission mode or a new worktree for a launch.
- [ ] **Instructions from extra folders.** Claude reads the workspace's own `CLAUDE.md`, but not those in extra folders. Setting `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` should make it read them too. The docs only mention folders passed with `--add-dir`, so it may work only in terminal launches. Find out whether background sessions read them when the folders come from `additionalDirectories`, and whether the desktop app can be told at all. If it works, add a setting. Conflicting instructions are not resolved by order, so this does not need a way to order folders. Until then, `@../folder/CLAUDE.md` in the workspace's `CLAUDE.md` works everywhere.
- [ ] **Let other windows cover the popup.** It stays on top until closed, which helps when dragging files in but can get in the way.
- [ ] **Extra folders for every workspace.** Folders that are always included, so that a shared one such as Downloads doesn't have to be added to each workspace.
- [ ] **Reopen recent sessions.** List a workspace's latest sessions and continue one instead of always starting a new one.
- [ ] **Create a workspace.** Make a new project folder from the popup and open it straight away.
- [ ] **Clean up attachments.** Show how much space the copies use and delete old ones on request.
- [ ] **Send to the launcher from File Explorer and Finder.** Right-click files and open the popup with them attached.
- [ ] **Finnish interface.**
- [ ] **Send straight away in Cowork.** Its link only fills in the prompt, and no way to send it was found.
- [ ] **Show where the changes are.** In a git project, a background session edits a separate worktree. Show this in the list of sent sessions.
- [ ] **Suggest a name for a saved prompt.** Waiting for a way that does not need the user to sign in to Claude. Asking Haiku through the `claude` command took 2 to 3 seconds, but needs a sign-in.

## Internal improvements

- [ ] **Collapse groups from the keyboard.** Headings can be collapsed only by clicking or by Tab and Enter, as the arrow keys move the text cursor in the search box.

- [ ] **Decomposed (NFD) names in extra folders.** Attachments get composed names when copied, but folders are passed as they are, so Claude may not find files whose names use NFD.
- [ ] **Keep the app test in the repo.** The popup was tested by driving the real app with a throwaway script. Turn that into `npm run test:app` and run it on Windows and Mac.
- [ ] **Sign and notarize the Mac app.** Removes the security warning on first open. Needs a paid Apple Developer account.
- [ ] **Sign the Windows app.** Avoids a possible SmartScreen warning on downloaded copies.
- [ ] **Keep settings outside the repo tree.** Launching into a git project can leave `.claude/settings.local.json` showing as an untracked file. Check for this and offer to exclude it locally.
- [ ] **Log file.** Errors outside the popup are only printed to the console, which an installed app doesn't show.
- [ ] **Monochrome Mac menu bar icon** that follows light and dark mode.
- [ ] **Try drawing without the GPU on a Mac.** On Windows it saves about 80 MB of memory.

## Dropped

- **Choose the model.** No good way was found. Background and terminal launches could pass `--model`, but the desktop app, where most launches open, doesn't take a model from the launcher: with `"model": "opus"` in the workspace's `.claude/settings.local.json`, its model picker still showed the usual model, whether the session was opened from the launcher or from the app (tested 22 December 2026). A choice that works only for some launches would be confusing, so pick the model in the app or with `/model` instead.

## Done

- [x] Short descriptions for workspaces, kept in the workspace, and a header with the chosen workspace's details.
- [x] Rename workspaces in the launcher, and shorten long names in the middle.
- [x] Groups: pin workspaces to the top, put them in named groups that can be collapsed, and order them by recent use or by hand. Design: https://claude.ai/artifact/TarEx5n27Ggyj7k8dF1nuc
- [x] Single workspaces: add a project folder in Settings without adding the folder that holds it.
- [x] Clearer popup: the prompt comes first with the saved prompts below it, links last, and everything that opens something is at the bottom.
- [x] Links and saved prompts change with the profile. Each can show in one, several or all of them.
- [x] Profiles: named sets of extra folders for one workspace, each with an optional saved prompt to fill in. The search finds them too.
- [x] Remove an extra folder from the list. It is not suggested again.
- [x] Open the workspace folder in File Explorer or PowerShell, or on a Mac in Finder or Terminal.
- [x] Links for each workspace, such as a dashboard: a web address or a file, which opens from the popup. Files inside the workspace are saved relative to it.
- [x] Sending in the background opens the list of sent sessions instead of closing the popup. This can be turned off in the list.
- [x] Less memory on Windows, a smaller Windows download, and fewer checks on sessions that wait for an answer.
- [x] Session history is read again only when it has changed.
- [x] Hide workspaces from the list and bring them back in Settings.
- [x] Show when a newer version is available.
- [x] Choose Code or Cowork for each workspace.
- [x] Send the prompt in the background, follow the session, and open it in the desktop app from a notification.
- [x] Saved prompts per workspace or shared, stored with the projects.
- [x] New look with an indigo accent, icons, last used times, and light and dark themes.
- [x] Close button and `Esc` hint. Closing keeps the draft.
- [x] The popup says that extra folders are remembered for the workspace.
- [x] Attachment copies get composed (NFC) names, so Claude finds files with ä and ö in their names.
- [x] First version: popup, hotkey, workspace scan, attachments, extra folders, desktop and terminal launch.
