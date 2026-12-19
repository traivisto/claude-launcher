# Backlog

Ideas, not a schedule. Within each section, the most useful items come first.

## To verify

Built, but not yet confirmed in real use.

- [ ] Extra folders reach a session opened in the desktop app (`additionalDirectories` in the workspace's `.claude/settings.local.json`).
- [ ] "Send now in terminal" with the real `claude` command, once it is signed in.
- [ ] On a Mac: hotkey, tray icon, drag and drop, pasting images, opening in desktop, opening in Terminal, starting at login.
- [ ] On Windows: "Start when the computer starts" after a real restart.

## New features

- [ ] **Send the first prompt straight away** (requested, design not decided). Tested on Windows on 2026-12-19 with `claude` 2.1.351: `claude --bg` starts working at once, `claude agents --json --all` tells whether it is done or waiting for permission, and `claude --desktop --resume <id>` opens it in the desktop app after `claude stop`. `--desktop` needs a real terminal window. Proposal: `Enter` sends in the background and a notification opens the session in the desktop app. Open questions: continuing after a permission prompt was interrupted, extra folders (each must already be trusted in Claude), changes landing in a separate worktree in git projects, and Mac.
- [ ] **Choose Code or Cowork per workspace** (requested). `claude://cowork/new` takes several folders and files. Not tried yet.
- [ ] **Extra folders in a saved prompt.** Choosing the prompt would also tick the folders it needs. Paths differ between computers.
- [ ] **Let other windows cover the popup.** It stays on top until closed, which helps when dragging files in but can get in the way.
- [ ] **Extra folders for every workspace.** Folders that are always included, so that a shared one such as Downloads doesn't have to be added to each workspace.
- [ ] **Reopen recent sessions.** List a workspace's latest sessions and continue one instead of always starting a new one.
- [ ] **Remove an extra folder from the list.** Today a folder can be unticked but stays listed.
- [ ] **Pin or hide workspaces.** Keep favourites at the top and leave out folders such as `archive`.
- [ ] **Create a workspace.** Make a new project folder from the popup and open it straight away.
- [ ] **Clean up attachments.** Show how much space the copies use and delete old ones on request.
- [ ] **Send to the launcher from File Explorer and Finder.** Right-click files and open the popup with them attached.
- [ ] **Terminal launch options.** Choose the model, permission mode or a new worktree for a launch.
- [ ] **Finnish interface.**

## Internal improvements

- [ ] **Decomposed (NFD) names in extra folders.** Attachments get composed names when copied, but folders are passed as they are, so Claude may not find files whose names use NFD.
- [ ] **Keep the app test in the repo.** The popup was tested by driving the real app with a throwaway script. Turn that into `npm run test:app` and run it on Windows and Mac.
- [ ] **Sign and notarize the Mac app.** Removes the security warning on first open. Needs a paid Apple Developer account.
- [ ] **Sign the Windows app.** Avoids a possible SmartScreen warning on downloaded copies.
- [ ] **Update notice.** Tell the user when a newer release exists. Releases are in a private repo, so this needs a sign-in or a public download location.
- [ ] **Keep settings outside the repo tree.** Launching into a git project can leave `.claude/settings.local.json` showing as an untracked file. Check for this and offer to exclude it locally.
- [ ] **Log file.** Errors outside the popup are only printed to the console, which an installed app doesn't show.
- [ ] **Monochrome Mac menu bar icon** that follows light and dark mode.
- [ ] **Read less session history.** Suggestions read up to five whole session files each time a workspace is selected. Remember the result until a session changes.

## Done

- [x] Saved prompts per workspace or shared, stored with the projects.
- [x] New look with an indigo accent, icons, last used times, and light and dark themes.
- [x] Close button and `Esc` hint. Closing keeps the draft.
- [x] The popup says that extra folders are remembered for the workspace.
- [x] Attachment copies get composed (NFC) names, so Claude finds files with ä and ö in their names.
- [x] First version: popup, hotkey, workspace scan, attachments, extra folders, desktop and terminal launch.
