# MoruDesk

**English** | [한국어](README.ko.md)

**An open-source AI desktop app for Windows that works with your own LiteLLM gateway.** Work on Korean office documents (HWPX/HWP), Word, Excel, PowerPoint and PDF files, analyze data and draw charts, all by chatting. Built on [OpenCode](https://opencode.ai).

**[⬇ Download for Windows](https://github.com/sort-tech/MoruDesk/releases/latest)** · [Connect your LiteLLM](#connect-your-litellm) · [App features](#app-features) · [Report a problem](#reporting-problems)

![MoruDesk's new-session screen with cards for Hangul documents, summaries, polishing, Excel and charts, comparing documents and translation](images/new-session.en.png)

- **Korean documents:** writes official documents and reports as `.hwpx`, reads `.hwp` and `.hwpx`, and compares two documents side by side.
- **Excel and data:** aggregates CSV and Excel files with Python and draws charts. Python comes with the app, so there is nothing else to install.
- **Models from your server:** chat, image, video and speech models are read from your own LiteLLM gateway.
- **You approve what runs:** approval modes set how much file editing and command running you hand over.

The built-in instructions make the assistant answer in Korean by default. To change that, write your own instructions in `%USERPROFILE%\.config\opencode\AGENTS.md`.

## Connect your LiteLLM
You need a Windows PC, a running [LiteLLM proxy](https://docs.litellm.ai/docs/simple_proxy) and an API key for it.

1. Download `MoruDesk-Setup-x.y.z.exe` from the [latest release](https://github.com/sort-tech/MoruDesk/releases/latest) and install it.
2. In the app, open **Settings → Providers → LiteLLM gateway** and save the address (for example `http://litellm.example.com:4000`) and the API key.
3. Once the model list fills in, start a new session and pick a card or just ask.

Image, video and speech features work only when the gateway has such models. To hand out the address and key to many PCs at once, use the [deploy folder](#install) below. For applying the settings by hand and the app patches, see [GUIDE.md](GUIDE.md) (Korean).

## Install
**Installing `MoruDesk-Setup-x.y.z.exe` from the [latest release](https://github.com/sort-tech/MoruDesk/releases/latest) is all it takes (Windows).** When the app starts, it puts the instructions, commands, skills and image/video/speech tools (`config\`) into `%USERPROFILE%\.config\opencode` and registers the `media` tool in `opencode.json`. Then save the address and key under Settings → Providers → LiteLLM gateway, and the app reads the chat models and the image, video and speech models from the gateway.
- Files the user changed are never overwritten; only files still exactly as the app put them change with an app update. Files that were there before the app's first run are kept in `.multicode-backup\<date>\` before being replaced.
- The setup is not code-signed. If Windows SmartScreen warns on the first install, choose **More info → Run anyway**.
- On a PC with MultiCode 1.0.x (the old name), the setup moves the app's settings over and removes the old app. Conversations and the gateway key stay as they are.
- On a PC where the app manages the config, the daily update task (`update-config.ps1`) skips the config.
- If your company gave you a **deploy folder** with the address and key in it, double-click its `install.cmd`. The deploy folder's install and connect scripts are not in this repository.
- To set up the official OpenCode by hand, without the app, see chapters 1–7 of [GUIDE.md](GUIDE.md) (Korean).

## Browser control (optional)
MoruDesk works on websites for you (opens, reads, clicks, types) in **your own Chrome or Edge**, with your logins. It uses the open source [browse](https://github.com/anomalyco/browse) (MIT). MoruDesk is installed without it; add it when you need it (MoruDesk 1.0.9 or newer on Windows).
1. Ask for something in your browser, such as "open my mail in Chrome", and press **Install** above the message box. The same button is in Settings → Browser, until browser control is set up.
2. Add the **browse** extension on the page that opens in Chrome (or Edge when there is no Chrome). It connects by itself.
3. Send your request again.

- What the AI reads on a page is sent to the model server, and what it submits is really submitted with your account. The Ask first, Accept edits and Plan modes ask before clicking, typing or submitting on a page (opening and reading pages does not ask); **the Auto mode does not ask.** If that worries you, make a separate Chrome profile and add the extension there.
- A pinned version of the program is downloaded from npm, checked, and put in `%USERPROFILE%\.local\bin`, with automatic updates off.
- The program is not code signed, so Smart App Control or a company policy may block it.
- The button needs the internet: a PC that cannot reach npm and the Chrome Web Store is told so instead.
- Remove: download [install-browser.ps1](install-browser.ps1) from this repository and run `powershell -ExecutionPolicy Bypass -File install-browser.ps1 -Remove`, then delete the browse extension in the browser.

## Updates
- **PCs with the MoruDesk app:** the app's auto-update also updates the config and Python. The daily update task is not used.
- **CLI-only PCs:** when installed from a deploy folder, `MultiCode-ConfigUpdate` in Task Scheduler refreshes `config\` daily at 09:00 from this repository's **latest release** (the main branch when there is no release). It leaves `opencode.json` and the API key alone.
- For whoever ships: follow [RELEASE.md](RELEASE.md) (Korean): bump `app/VERSION` and push an `app-vX.Y.Z` tag. When the build finishes a GitHub release is created; installed apps auto-update and CLI-only PCs pick it up the next day. Ship config-only changes (`config\`) the same way.
- The same task also updates the portable Python when the `python-runtime` release has a newer version.
- To update right now: `powershell -ExecutionPolicy Bypass -File %USERPROFILE%\.config\opencode\update-config.ps1 -Force`

## Reporting problems
- The app's error screen (**Report on GitHub**), Help > **Report a bug** / **Send feedback**, and the link printed when a deploy folder's script fails all open this repository's [issue forms](.github/ISSUE_TEMPLATE) (a GitHub account is needed).
- The form opens with the error, step, version and OS filled in. **This repository is public**, so API keys, tokens, server addresses, IPs, emails and user names are masked, but check once more before posting. Logs are never attached automatically.

## Python included
The app comes with a portable Python, so document and data work runs on PCs without Python. It needs no admin rights, and the app adds the `mc-python` command to PATH.
- Documents: python-docx, python-pptx, openpyxl, python-hwpx, pypdf, pypdfium2, pdfplumber
- Data: pandas (+pyarrow), duckdb (+an encodings extension that reads CP949 directly), python-calamine, charset-normalizer
- Statistics: scipy, statsmodels, scikit-learn · Charts: matplotlib, seaborn, plotly, the Korean font Pretendard (OFL)
- Full list: `runtime\requirements.txt`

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

For the details of each change, see [app/README.md](app/README.md) (Korean).

## Built-in commands, skills and tools
| Kind | Name | What it does |
|---|---|---|
| Command | `/hwp` | Writes Hangul documents and reports (.hwpx) |
| Command | `/summarize` | Summarizes a file (Hangul included) or pasted text |
| Command | `/polish` | Polishes wording in an official tone, drafts replies |
| Command | `/compare` | Compares two documents (Hangul, Word, PDF, Excel), old against new. The `mc_compare` tool finds the changes and can save them as .docx, .xlsx or .hwpx |
| Tool | `mc_convert` | Converts documents: Hangul↔Word, .hwp→.hwpx, and through the PC's own Office or Hangul, PDF and old .doc/.ppt/.xls → new formats. For distribution or password-protected files, and anything it cannot do, it tells the user what to do |
| Tool | `mc_doc` | Creates Word and PowerPoint files: the AI writes only the content, and the tool sets the paper (A4, 16:9), fonts, tables and charts. It splits long content over several slides, and on saving reports text that overflows, empty cells and leftover sample text |
| Command | `/translate` | Korean ↔ English translation |
| Command | `/email` | Drafts a work email |
| Command | `/minutes` | Meeting notes → minutes as a Word file |
| Command | `/ppt` `/word` `/excel` | Slides, documents and spreadsheets |
| Command | `/image` `/video` `/voice` | Image, video and speech generation (the gateway's image, video and speech models) |
| Command | `/review` | Reviews code changes |
| Skill | office-pptx, office-docx, office-xlsx, office-hwp, pdf | How to create and read document files (Hangul .hwp/.hwpx included) |
| Skill | data-analysis | Large CSV/Excel aggregation, statistics, forecasting, charts and dashboards (pandas / duckdb, shared helpers in `mc_data.py`) |
| MCP | media | The gateway's image, video and speech tools (`generate_image`, `generate_video`, `video_status`, `generate_speech`) and picture reading (`read_image`: reads scanned PDFs and complex tables with the gateway's vision model) |
| Instructions | MORUDESK.md | Answers in Korean, saves output under `generated\`, saves "remember this" notes, and lasting things you mention (with an undo button), to memory.md, which every conversation gets. Edit your own instructions and memories in Settings > Instructions & memory |

## Adding features
| What | Where |
|---|---|
| Shared instructions | `config\AGENTS.md` (the app installs it as `MORUDESK.md`) |
| Slash command | `config\commands\<name>.md` (`$ARGUMENTS` in the body receives the input) |
| Skill | `config\skills\<name>\SKILL.md` |
| Dedicated agent | `config\agents\<name>.md` |
| MCP server | `mcp` in `opencode.json` |
| Per-project settings | `opencode.json` and `AGENTS.md` at each project's root |

## License
MoruDesk is source-available under the [Business Source License 1.1](LICENSE). It is not an open source license.

- **Individuals, and organizations with fewer than 100 people:** free to use, including for work. Count employees and individual contractors, affiliates included.
- **Organizations with 100 people or more:** free to test and evaluate. Production use needs a separate license from the licensor.
- Each version changes to the Apache License 2.0 four years after it is published.
- Versions up to 1.0.9 stay under the Apache License 2.0.

This is a summary; [LICENSE](LICENSE) is what applies.

The desktop app is built from [OpenCode](https://github.com/anomalyco/opencode), © Anomaly Innovations, Inc., under the MIT License. MoruDesk keeps a copy of OpenCode v2.4.6 in `app/` and changes it there. OpenCode's MIT license is reproduced in [NOTICE](NOTICE), and its copyright line and third-party notices stay in the app (Settings → About).
