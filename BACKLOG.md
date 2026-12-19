# Backlog

Ideas, not a schedule. Within each section, the most useful items come first.

## To verify

Built, but not yet confirmed in real use.

- [ ] Extra folders reach a session opened in the desktop app (`additionalDirectories` in the workspace's `.claude/settings.local.json`).
- [ ] "Send now in terminal" with the real `claude` command, once it is signed in.
- [ ] On a Mac: hotkey, tray icon, drag and drop, pasting images, opening in desktop, opening in Terminal, starting at login.
- [ ] On Windows: "Start when the computer starts" after a real restart.

## New features

- [ ] **Send the first prompt straight away in the desktop app** (requested). Claude's `claude://code/new` link only fills in the prompt, and no documented option sends it. To investigate: start the session with the `claude` command, then open that session in the desktop app. This needs a signed-in and newer `claude` (`--desktop` needs 2.1.285 or later). Don't simulate an Enter key press: it could land in the wrong window, and the folder confirmation appears first.
- [ ] **Let other windows cover the popup.** It stays on top until closed, which helps when dragging files in but can get in the way.
- [ ] **Extra folders for every workspace.** Folders that are always included, so that a shared one such as Downloads doesn't have to be added to each workspace.
- [ ] **Reopen recent sessions.** List a workspace's latest sessions and continue one instead of always starting a new one.
- [ ] **Saved prompts.** Reusable first prompts, per workspace or shared, such as "Review the latest changes".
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

- [x] New look with an indigo accent, icons, last used times, and light and dark themes.
- [x] Close button and `Esc` hint. Closing keeps the draft.
- [x] The popup says that extra folders are remembered for the workspace.
- [x] Attachment copies get composed (NFC) names, so Claude finds files with ä and ö in their names.
- [x] First version: popup, hotkey, workspace scan, attachments, extra folders, desktop and terminal launch.
