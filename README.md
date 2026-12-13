# MoruDesk: OpenCode + in-house LiteLLM gateway install package

**English** | [한국어](README.ko.md)

This package connects [OpenCode](https://opencode.ai) to an in-house LiteLLM gateway and installs commands, skills and image/video tools for everyday users along with it.

For the full build-out (how to apply it by hand, custom app patches included), see [GUIDE.md](GUIDE.md) (Korean).

## Install
**With the app: installing `MoruDesk-Setup-x.y.z.exe` from the [latest release](https://github.com/sort-tech/MoruDesk/releases/latest) is all it takes (Windows).** When the app starts, it puts the instructions, commands, skills and image/video/speech tools (`config\`) into `%USERPROFILE%\.config\opencode` and registers the `media` tool in `opencode.json`. Then save the address and key under Settings → Providers → LiteLLM gateway, and the app reads the chat models and the image, video and speech models from the gateway.
- Files the user changed are never overwritten; only files still exactly as the app put them change with an app update. Files that were there before the app's first run are kept in `.multicode-backup\<date>\` before being replaced.
- The setup is not code-signed. If Windows SmartScreen warns on the first install, choose **More info → Run anyway**.
- On a PC with MultiCode 1.0.x (the old name), the setup moves the app's settings over and removes the old app. Conversations and the gateway key stay as they are.
- On a PC where the app manages the config, the daily update task (`update-config.ps1`) skips the config.

**Address and key in one go (deploy folder):** put `MoruDesk-Setup*.exe`, `install.cmd`, `install-opencode.ps1` and `config.json` in one folder and double-click `install.cmd`. It installs the app from that folder's setup (reinstalls or updates an existing one, and skips it when a newer version is installed), connects with the gateway address and key in `config.json`, and starts the app. It does not ask for a key.
```json
{
  "gateway": "http://192.168.123.104:4100",
  "apiKey": "sk-..."
}
```
- `gateway`, `apiKey`: the gateway and key reachable directly on the office network (`install.cmd`). `connect.cmd` (outside) uses the default tunnel `llm-test.opsora.dev` on port 4100 with the same `apiKey`. Add `"tunnel": { "hostname": "...", "localport": 4100 }` only for a different tunnel.
- Site values (optional): `defaultModel` and `smallModel` name the default and helper models (or part of the name); `compactionBuffer` is how many tokens stay free before the conversation is summarized. When the gateway does not report a model's context length (`max_input_tokens`), the app assumes 200,000 tokens. If the server stops at 64K and the gateway settings cannot be changed, `"compactionBuffer": 150000` makes it summarize at 50,000. If the gateway reports more than the server really allows (the model's own maximum), set the server's limit with `"contextLimit": 65536`.
- See `config.example.json` for an example. **A `config.json` with a key is never committed** (`.gitignore`). Anyone who receives the deploy folder can use that key, so issue a key per person or use a key with a usage limit.
- The key is stored in the PC's user environment variable `LITELLM_API_KEY`; `opencode.json` only holds `{env:LITELLM_API_KEY}`.

**CLI without the app:**
1. Download this repository (Code → Download ZIP, or the latest zip in Releases) and unzip it.
2. Double-click `install.cmd` and enter your personal LiteLLM API key when asked.
   - The MoruDesk app setup (.exe) includes Python, so there is nothing else to download.
   - For a CLI-only PC without internet, download `multicode-python-win64.zip` from the `python-runtime` release, put it next to `install.cmd` and run it.

## Testing from outside (tunnel)
Outside the office network, double-click `connect.cmd`. The steps below happen only the first time; after that, a double-click connects and starts the program right away.
1. When the browser opens, enter your registered email, then the one-time code sent to it (valid for 24 hours)
2. The first time, the install continues. It uses `apiKey` from `config.json` if present, otherwise it asks for a key (one you got from the administrator)
3. MoruDesk starts

- The minimized `MoruDesk tunnel` window on the taskbar is the connection. Closing it disconnects; run `connect.cmd` again to reconnect.
- The default tunnel is `llm-test.opsora.dev` on local port 4100. For another site, ship `tunnel.hostname` and `tunnel.localport` in `config.json`. (The older packages' `site.txt` is still read.)
- If `cloudflared.exe` is missing, it is downloaded from Cloudflare's official GitHub release into `%LOCALAPPDATA%\MultiCode`.

## Browser control (optional)
MoruDesk works on websites for you (opens, reads, clicks, types) in **your own Chrome or Edge**, with your logins. It uses the open source [browse](https://github.com/anomalyco/browse) (MIT). MoruDesk is installed without it; add it when you need it (MoruDesk 1.0.9 or newer on Windows).
1. Ask for something in your browser, such as "open my mail in Chrome", and press **Install** above the message box. The same button is in Settings → Browser, until browser control is set up.
2. Add the **browse** extension on the page that opens in Chrome (or Edge when there is no Chrome). It connects by itself.
3. Send your request again.

- What the AI reads on a page is sent to the model server, and what it submits is really submitted with your account. The Ask first, Accept edits and Plan modes ask before clicking, typing or submitting on a page (opening and reading pages does not ask); **the Auto mode does not ask.** If that worries you, make a separate Chrome profile and add the extension there.
- A pinned version of the program is downloaded from npm, checked, and put in `%USERPROFILE%\.local\bin`, with automatic updates off. For a PC without internet, put `browse-windows-x64-baseline-0.4.0.tgz` next to `install-browser.ps1` (the extension still has to come from the web store).
- The program is not code signed, so Smart App Control or a company policy may block it.
- The button needs the internet: a PC that cannot reach npm and the Chrome Web Store is told so instead.
- Without the app's button: download this repository (Code → Download ZIP), unzip it and double-click `install-browser.cmd`, then restart MoruDesk. To install it together with MoruDesk: `install.cmd -Browser`, or `"browser": true` in `config.json`.
- Remove: `install-browser.cmd -Remove`, then delete the browse extension in the browser.

## Updates
- **PCs with the MoruDesk app:** the app's auto-update also updates the config and Python. The install script does not register the daily task and removes one registered earlier.
- **CLI-only PCs:** the install registers `MultiCode-ConfigUpdate` in Task Scheduler, which refreshes `config\` daily at 09:00 from this repository's **latest release** (the main branch when there is no release). It leaves `opencode.json` and the API key alone.
- For whoever ships: follow [RELEASE.md](RELEASE.md) (Korean): bump `app/VERSION` and push an `app-vX.Y.Z` tag. When the build finishes a GitHub release is created; installed apps auto-update and CLI-only PCs pick it up the next day. Ship config-only changes (`config\`) the same way.
- The same task also updates the portable Python when the `python-runtime` release has a newer version.
- To update right now: `powershell -ExecutionPolicy Bypass -File %USERPROFILE%\.config\opencode\update-config.ps1 -Force`
- To turn off automatic updates: `install.cmd -NoAutoUpdate`

## Reporting problems
- The app's error screen (**Report on GitHub**), Help > **Report a bug** / **Send feedback**, and the link printed when `install.cmd` or `connect.cmd` fails all open this repository's [issue forms](.github/ISSUE_TEMPLATE) (a GitHub account is needed).
- The form opens with the error, step, version and OS filled in. **This repository is public**, so API keys, tokens, server addresses, IPs, emails and user names are masked, but check once more before posting. Logs are never attached automatically.

## What the install script does
When `MoruDesk-Setup*.exe` sits next to it, `install.cmd` installs the app first. On a PC with the app, the app takes care of steps 5 and 6.
1. Checks the gateway (default `http://192.168.0.3:4000`) answers
2. Asks for the API key (not shown on screen; a reinstall against the same gateway reuses the saved key, a new address asks again) and registers it as the user environment variables `LITELLM_API_KEY` and `LITELLM_BASE_URL`
3. Installs OpenCode with `npm install -g opencode-ai` when it is missing (needs Node.js; without it, points you to the desktop app)
4. Reads the chat models the key can use and registers them in `%USERPROFILE%\.config\opencode\opencode.json`
   - Hides OpenCode's default free models and shows only the gateway's models
   - Registers the image/video/speech MCP server (`media`, which runs `config\mcp\media-mcp.py` with the portable Python)
   - Backs up the existing file as `opencode.json.bak-<date>`
5. Copies the `config\` folder (instructions, commands, skills, MCP scripts) into the global config folder
6. Installs a portable Python: unzips it into `%LOCALAPPDATA%\MultiCode\python` and adds the `mc-python` command to PATH (no Python on the PC or admin rights needed)
   - Documents: python-docx, python-pptx, openpyxl, python-hwpx, pypdf, pypdfium2, pdfplumber
   - Data: pandas (+pyarrow), duckdb (+an encodings extension that reads CP949 directly), python-calamine, charset-normalizer
   - Statistics: scipy, statsmodels, scikit-learn · Charts: matplotlib, seaborn, plotly, the Korean font Pretendard (OFL)
   - Full list: `runtime\requirements.txt`
   - The bundle is looked for as a zip next to `install.cmd`, then in the GitHub release `python-runtime`
7. Restarts the OpenCode background server and asks one test question

## App features
- **Task cards:** the new-session screen offers Hangul document, Summarize, Polish writing, Excel and charts, Compare documents and Translate.
- **Approval modes** (under the composer; Auto is the default on a new PC)

  | Mode | What it does |
  |---|---|
  | Ask first | Reads and searches on its own; asks before every file edit and command |
  | Accept edits | Creates and changes project files on its own; asks before commands |
  | Auto | Runs most actions; asks before installing, moving, `git push` and files outside the project |
  | Plan | Only reads, without changing files, then proposes a plan |

  Deletes ask even after "always allow". The one exception is Auto mode when the message you just wrote ordered the delete.
- **Previews:** finished documents and images open beside the conversation; audio and video play inside it.
- **Attachments:** a file dropped from outside the working folder is copied into its `첨부` (attachments) folder. The original is left alone.
- **Korean files:** text and CSV files saved as CP949, and Korean file names, are read without garbling.
- **Error help:** model errors such as no connection, missing key or missing model are explained in plain Korean, with a button that opens the connection settings when they can be fixed there.

For the details of each patch, see [app/README.md](app/README.md) (Korean).

## Built-in commands, skills and tools
| Kind | Name | What it does |
|---|---|---|
| Command | `/hwp` | Writes Hangul documents and reports (.hwpx) |
| Command | `/summarize` | Summarizes a file (Hangul included) or pasted text |
| Command | `/polish` | Polishes wording in an official tone, drafts replies |
| Command | `/compare` | Compares two documents (Hangul, Word, PDF, Excel), old against new. The `mc_compare` tool finds the changes and can save them as .docx, .xlsx or .hwpx |
| Command | `/translate` | Korean ↔ English translation |
| Command | `/email` | Drafts a work email |
| Command | `/minutes` | Meeting notes → minutes as a Word file |
| Command | `/ppt` `/word` `/excel` | Slides, documents and spreadsheets |
| Command | `/image` `/video` `/voice` | Image, video and speech generation (the gateway's image, video and speech models) |
| Command | `/review` | Reviews code changes |
| Skill | office-pptx, office-docx, office-xlsx, office-hwp, pdf | How to create and read document files (Hangul .hwp/.hwpx included) |
| Skill | data-analysis | Large CSV/Excel aggregation, statistics, forecasting, charts and dashboards (pandas / duckdb, shared helpers in `mc_data.py`) |
| MCP | media | The gateway's image, video and speech tools (`generate_image`, `generate_video`, `video_status`, `generate_speech`) and picture reading (`read_image`: reads scanned PDFs and complex tables with the gateway's vision model) |
| Instructions | AGENTS.md | Answers in Korean, saves output under `generated\`, saves "remember this" notes to memory.md |

## Options
```
install.cmd -ApiKey sk-xxxx                 # use this key without asking
install.cmd -GatewayUrl http://10.0.0.5:4000
install.cmd -DefaultModel gemma              # default model: the one whose name contains this (default gpt-oss)
install.cmd -SmallModel gemma                # helper model, picked the same way (default gemma)
install.cmd -ModelPrefix sy                  # prefix to pick when a model exists as both gb- and sy- (default gb)
install.cmd -SkipInstall -SkipTest -SkipPython
install.cmd -PythonZip D:\multicode-python-win64.zip
install.cmd -Browser                        # also install browser control
```
Don't write keys into scripts or this folder. Each person should use their own key.

## Adding features
| What | Where |
|---|---|
| Shared instructions | `config\AGENTS.md` |
| Slash command | `config\commands\<name>.md` (`$ARGUMENTS` in the body receives the input) |
| Skill | `config\skills\<name>\SKILL.md` |
| Dedicated agent | `config\agents\<name>.md` |
| MCP server | add it to the script's `mcp` section |
| Per-project settings | `opencode.json` and `AGENTS.md` at each project's root |

## License
MoruDesk is source-available under the [Business Source License 1.1](LICENSE). It is not an open source license.

- **Individuals, and organizations with fewer than 100 people:** free to use, including for work. Count employees and individual contractors, affiliates included.
- **Organizations with 100 people or more:** free to test and evaluate. Production use needs a separate license from the licensor.
- Each version changes to the Apache License 2.0 four years after it is published.
- Versions up to 1.0.6 stay under the Apache License 2.0.

This is a summary; [LICENSE](LICENSE) is what applies.

The desktop app is built from [OpenCode](https://github.com/anomalyco/opencode), © Anomaly Innovations, Inc., under the MIT License. The patches in `app/patches` change that source. OpenCode's MIT license is reproduced in [NOTICE](NOTICE), and its copyright line and third-party notices stay in the app (Settings → About).
