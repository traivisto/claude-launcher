# Claude Launcher

A hotkey popup that opens a Claude Code workspace, with an optional first prompt, attachments and extra folders.

## Install

Download the file for your computer from the [latest release](https://github.com/traivisto/claude-launcher/releases/latest). The repo is private, so sign in to GitHub first. The Claude desktop app must be installed.

**Mac** (`mac-apple-silicon` for M-series Macs, `mac-intel` for older ones)

1. Unzip the file and move **Claude Launcher** to Applications.
2. Open it. macOS blocks it the first time, because the app isn't signed with an Apple developer account.
3. Go to System Settings > Privacy & Security, scroll down and choose **Open Anyway**.

**Windows:** unzip the file into a folder of its own and run `Claude Launcher.exe`.

On first start, add the folder that holds your projects. Settings aren't shared between computers.

## Use

Press `Alt+Shift+Space` (change it in Settings), then:

| Key | Action |
|---|---|
| Type, `↑` `↓` | Find and choose a workspace |
| `Tab` | Go to the prompt |
| `Ctrl+1` to `Ctrl+9` (`⌘` on a Mac) | Use a saved prompt |
| `Enter` | Open in the Claude desktop app. Confirm the folder there, then press Enter to send |
| `Ctrl+Enter` | Open a terminal and send the prompt now. Needs a signed-in `claude` command |
| `Shift+Enter` | New line in the prompt |
| `Esc` or ✕ | Close the popup and keep the draft |

Drop files anywhere in the popup to attach them, or paste them. Dropped folders become extra folders.

## How it works

- Every folder directly inside the folders chosen in Settings is a workspace. Those with a `.claude` folder, a `CLAUDE.md` or Claude Code history come first, most recent at the top.
- Extra folders are suggested from the workspace's `CLAUDE.md` and from files its recent sessions used. Ticks are remembered per workspace.
- Opening in the desktop app writes the ticked folders to `permissions.additionalDirectories` in the workspace's `.claude/settings.local.json`. Only entries the launcher added are ever removed. Terminal launches use `--add-dir` instead.
- Saved prompts are in the workspace's `.claude/launcher-prompts.json`. Those shown in every workspace are in `launcher-prompts.json` in the folder that holds the workspaces. Both follow the projects if the folders sync. In a git project, the prompts can end up in the repo.
- Attached files are copied to `~/.claude-launcher/attachments/<workspace>/`, and the prompt lists their paths. Copies are never deleted automatically.
- Prompts too long to pass directly are saved to a file there, and Claude is asked to read it.
- Settings are in `~/.claude-launcher/config.json`.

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
