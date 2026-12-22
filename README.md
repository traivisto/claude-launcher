# Claude Launcher

A hotkey popup that opens a Claude Code workspace, with an optional first prompt, attachments and extra folders.

## Install

Download the file for your computer from the [latest release](https://github.com/traivisto/claude-launcher/releases/latest). The Claude desktop app must be installed.

**Mac** (`mac-apple-silicon` for M-series Macs, `mac-intel` for older ones)

1. Unzip the file and move **Claude Launcher** to Applications.
2. Open it. macOS blocks it the first time, because the app isn't signed with an Apple developer account.
3. Go to System Settings > Privacy & Security, scroll down and choose **Open Anyway**.

**Windows:** unzip the file into a folder of its own and run `Claude Launcher.exe`.

**Update:** the popup shows an **Update** button when a newer version is out. Download it, quit the launcher from its tray or menu bar icon, and replace the old app in the same place. Your settings are kept.

On first start, add the folder that holds your projects. Each folder inside it becomes a workspace. To add a project folder that is somewhere else, add it under **Single workspaces** in Settings. Settings aren't shared between computers.

## Use

Press `Alt+Shift+Space` (change it in Settings), then:

| Key | Action |
|---|---|
| Type, `↑` `↓` | Find and choose a workspace, or one of its profiles |
| `Tab` | Go to the prompt |
| `Ctrl+1` to `Ctrl+9` (`⌘` on a Mac) | Use a saved prompt |
| `Enter` | Open in the desktop app with the prompt filled in. Check it there, then press Enter to send |
| `Ctrl+Enter` | Send the prompt to Claude straight away, in the background (Code only) |
| `Ctrl+Shift+Enter` | Send the prompt in a terminal |
| `Shift+Enter` | New line in the prompt |
| `Esc` or ✕ | Close the popup and keep the draft |

Drop files anywhere in the popup to attach them, or paste them. Dropped folders become extra folders.

Long names are shortened in the middle, so that their end shows. To give a workspace a shorter name, such as a Teams channel's instead of its whole synced folder name, right-click it and choose **Name and description…**. The folder itself isn't renamed. The dialog shows the full path, as does pointing at the workspace, and a search finds it by both names.

The same dialog takes an optional description of up to 120 characters, shown under the name in the list instead of when it was last used. The top of the popup shows the chosen workspace's name, its whole description, when it was last used and its folder, with **Edit** to change them.

To leave a folder out of the list, right-click it and choose **Hide workspace**. Settings lists the hidden ones and can bring them back. The folder itself isn't touched.

The two icons at the bottom of the popup open the workspace's folder in File Explorer or PowerShell (Finder or Terminal on a Mac). Right-click a workspace in the list for the same choices.

## Groups

Right-click a workspace and choose **Pin to top**, or **Move to group** to put it in a group of your own. You can also drag a workspace to another group, or within its group to change its place. `Ctrl+↑` and `Ctrl+↓` (`⌘` on a Mac) move the chosen workspace up and down in its group. Click a group's heading to collapse it.

Pinned workspaces are always first, then your groups, then the rest under **Other**. Until you use a group, the list has no headings. Each group shows either the most recently used first or the order you choose, and moving a workspace by hand changes it to your order. Change this, rename, reorder or delete groups in Settings. Deleting a group keeps its workspaces.

A search shows one list with each workspace's group next to it, and finds collapsed groups too. Searching for a group's name finds all of its workspaces.

## Profiles

Use profiles when the same workspace needs different extra folders at different times. Press **Add profile** at the top and name it. It starts with the folders ticked now, and ticks you change afterwards belong to the chosen profile. A profile can also fill in one of your saved prompts, but never replaces text you have written.

Links and saved prompts can change with the profile too. A new one shows only in the profile you add it in. To show it in others, tick them under **Show in profiles** when you add or edit it. Those saved before you had profiles show in all of them, as do prompts shown in every workspace. If you delete the only profile a link or prompt shows in, it shows in all the others.

The profile last used is remembered for each workspace. To go straight to another, type parts of both names: `rep ana` finds the profile Analysis in the workspace Reporting.

The ✕ next to an extra folder removes it from every profile of the workspace. It isn't suggested again, but you can add it back.

## Code or Cowork

Choose above the prompt where a workspace opens. The choice is remembered for each workspace, and Code is the default.

Cowork opens in the desktop app with the prompt, attachments and extra folders filled in. Confirm the folders there, then press Enter to send. The launcher cannot send the prompt for you in Cowork.

## Sending in the background

Press `Ctrl+Enter` to send. Claude starts working at once, and the popup shows the session in the list of those you have sent. Press `Esc` to close it, or **New prompt** to send another. A notification tells you when it is done or needs an answer. Click the notification to open the session in the desktop app. The pulse button at the top of the popup opens the list at any time.

To have the popup close after sending instead, untick **Show this list after sending** at the bottom of the list. A notification then confirms that the prompt was sent.

- Needs Claude Code 2.1.285 or later, signed in with `claude auth login`. The launcher has to keep running to show notifications.
- Claude must trust the workspace. If it does not yet, the popup offers to open a terminal where you can accept it.
- Sessions use your normal Claude Code permission mode. When Claude asks for permission, answer in a terminal, or open the session in the desktop app and ask Claude to continue.
- In a git project, Claude edits files in a separate worktree under `.claude/worktrees/`. To have it edit the project folder directly, set `{"worktree": {"bgIsolation": "none"}}` in the project's `.claude/settings.json`.

## How it works

- Every folder directly inside the folders chosen in Settings is a workspace, as is each single workspace added there. Those with a `.claude` folder, a `CLAUDE.md` or Claude Code history come first, most recent at the top.
- Extra folders are suggested from the workspace's `CLAUDE.md` and from files its recent sessions used. Ticks are remembered for each profile of a workspace.
- Sending in the background or opening in the desktop app writes the ticked folders to `permissions.additionalDirectories` in the workspace's `.claude/settings.local.json`. Only entries the launcher added are ever removed. Terminal launches use `--add-dir` instead.
- Saved prompts are in the workspace's `.claude/launcher-prompts.json`. Those shown in every workspace are in `launcher-prompts.json` in the folder that holds the workspaces. Both follow the projects if the folders sync. In a git project, the prompts can end up in the repo.
- A workspace's description is in its `.claude/launcher-workspace.json`, so it follows the project like saved prompts. Its name in the launcher is only in the launcher's settings.
- Links are in the workspace's `.claude/launcher-links.json`. A file inside the workspace is saved relative to it, so the link works wherever the workspace syncs to. Links and prompts refer to profiles by name, so on another computer they follow a profile with the same name, and show in every profile if there is none. A web address opens in the default browser and a file in the app that opens it.
- Attached files are copied to `~/.claude-launcher/attachments/<workspace>/`, and the prompt lists their paths. Copies are never deleted automatically.
- Prompts too long to pass directly are saved to a file there, and Claude is asked to read it.
- The launcher asks GitHub for the latest version number when it starts, and after that at most once a day when you open the popup.
- Settings, groups included, are in `~/.claude-launcher/config.json`.

## Develop

```
npm install
npm start
npm test
npm run build:win
```

The Windows app is written to `dist/Claude Launcher-win32-x64/`. `npm run build:mac` must be run on a Mac; the Mac version hasn't been tried by hand yet.

To publish a release, raise the version and push its tag. GitHub then tests, builds and publishes the Windows and Mac downloads:

```
npm version minor
git push --follow-tags
```

Plans are in [BACKLOG.md](BACKLOG.md).

Set `CLAUDE_LAUNCHER_DRY_RUN=1` to write each launch to `dry-run.json` instead of opening Claude, and `CLAUDE_LAUNCHER_HOME` to use a separate settings folder.
