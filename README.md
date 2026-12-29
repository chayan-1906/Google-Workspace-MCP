<div align="center">

<img src="https://raw.githubusercontent.com/chayan-1906/Google-Workspace-MCP/master/google-workspace.png" alt="Google Workspace MCP Server for Google Drive, Docs, Sheets and Slides" width="160"/>

# Google Workspace MCP Server

**Let Claude Desktop and Claude Code work in your Google Drive, Docs, Sheets and Slides. 115 tools, one app, no setup in Google Cloud.**

[![Latest release](https://img.shields.io/github/v/release/chayan-1906/Google-Workspace-MCP?label=release)](https://github.com/chayan-1906/Google-Workspace-MCP/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/chayan-1906/Google-Workspace-MCP/total)](https://github.com/chayan-1906/Google-Workspace-MCP/releases)
[![Stars](https://img.shields.io/github/stars/chayan-1906/Google-Workspace-MCP?style=flat)](https://github.com/chayan-1906/Google-Workspace-MCP/stargazers)
[![MCP](https://img.shields.io/badge/MCP-server-green)](https://modelcontextprotocol.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[**Download**](https://github.com/chayan-1906/Google-Workspace-MCP/releases/latest) · [Quick start](#quick-start) · [What you can ask](#what-you-can-ask) · [All 115 tools](#all-115-tools) · [FAQ](#faq) · [User guide](https://versed-blinker-33e.notion.site/Google-Workspace-MCP-User-Guide-20f0c027172280c8b84fd90fbe67596c)

</div>

---

Google Workspace MCP Server connects Claude Desktop, Claude Code and other AI apps to your Google account through the [Model Context Protocol](https://modelcontextprotocol.io/) (MCP). You ask in normal words, and the AI reads, writes and designs your real Google files.

> *"Read the PDF of the offer, put the prices into my Budget sheet, and make a short presentation about it."*

## Why this one?

### 🎬 Google Slides: real animations

Google's Slides API has no animations at all. This server can make them anyway: fade, fly, zoom and spin, on a click or by themselves, line by line, and with slide transitions. It can also set the colours and fonts of a whole presentation, and new slides use the theme that your presentation already has.

### ✍️ Google Docs: suggestions instead of surprises

The AI can write its changes as **suggestions**, so you accept or reject each one. It also works with tabs, tables, images, headers and footers, and saves a Doc as PDF, Word or EPUB.

### 📊 Google Sheets: more than filling cells

Read the formulas and not only the results, add charts, sort, filter and colour cells by a rule. Protect cells so that **each range has its own editors**, and copy a tab to another spreadsheet together with its protection.

### 📁 Google Drive: reads what is really in there

PDF, Word, Excel, PowerPoint, images, text and code, also in shared drives. Search, sort into folders, share with the right people, and look at old versions of a file.

### 💬 Comments everywhere

Read, write, answer and resolve comments: on certain words in a Doc, on one cell in a Sheet, or on one object of a slide.

### 🔒 Nothing in between

The app runs on your own computer and talks to Google directly. There is no server of ours, no account to create, and no tracking. Deleted files go to the trash of Google Drive, where you can restore them for 30 days.

## Quick start

You need a Google account, and [Claude Desktop](https://claude.ai/download) or [Claude Code](https://code.claude.com/docs). It works the same in both. No programming.

### 1. Download the app

| Your computer | File |
|---|---|
| Mac with an Apple chip (M1 or newer) | [**Download `google-workspace`**](https://github.com/chayan-1906/Google-Workspace-MCP/releases/latest/download/google-workspace) |
| Windows (64-bit) | [**Download `google-workspace.exe`**](https://github.com/chayan-1906/Google-Workspace-MCP/releases/latest/download/google-workspace.exe) |

Put it in a folder where it can stay, because Claude starts it from there.

### 2. Start it once

**Windows:** double-click the file. If Windows shows a blue warning, click **More info**, then **Run anyway**.

**Mac:** open the Terminal and run these three lines, one after the other.

```
chmod +x <path to the app>
xattr -c <path to the app>
<path to the app>
```

> **What is `<path to the app>`?** It is the place where the file you downloaded is on your computer. You don't have to type it: drag the file into the Terminal window, and the path appears by itself.

### 3. Log in with Google

While the app is running, open **http://localhost:20251/auth** in your browser and allow the access.

Google shows the page *"Google hasn't verified this app"*, because this is a free project by one person and not a company. Click **Advanced**, then the link to continue. If you don't want that, you can [use your own Google client](#build-it-yourself).

### 4. Connect it to Claude

**Claude Desktop:** the app has already added itself. Quit Claude completely and open it again.

**Claude Code:** run this one command in the Terminal. It then works in all your projects.

```
claude mcp add --scope user google-workspace -- <path to the app>
```

Then try this in either of them:

> *"Which Google account am I logged in with? Show me my newest files in Drive."*

You log in only once, and both use the same login.

<details>
<summary><b>Use it with another MCP app</b></summary>

<br>

It works with apps that can start a local (stdio) MCP server. Most of them take settings like these:

```json
{
  "mcpServers": {
    "google-workspace": {
      "command": "<path to the app>"
    }
  }
}
```

I test it with Claude Desktop and Claude Code.

</details>

## What you can ask

**Google Slides**

- *"Make a presentation from this Google Doc, with speaker notes."*
- *"Let the points on slide 3 come in one by one, and fade to the next slide."*
- *"Give this presentation a dark blue background and the font Inter."*
- *"Add the chart from my Sales sheet to slide 5."*

**Google Docs**

- *"Check this contract for mistakes and write your changes as suggestions."*
- *"Add a table with the three offers below the second heading."*
- *"Answer the unresolved comments, and resolve the ones that are done."*

**Google Sheets**

- *"Add a total for each month and a chart below the table."*
- *"Protect the formulas, so only I can change them."*
- *"Copy the tab January into my new sheet."*

**Google Drive**

- *"Read the PDF of the rental contract and tell me when it ends."*
- *"Find all files that Anna shared with me about the website."*
- *"What changed in this Doc since the last version?"*

## Tips

**📁 Google Drive: ask about a file without opening it.** The AI can read PDF, Word, Excel and PowerPoint files, also in shared drives. For example: *"Compare the two offers in the folder 'New Office'."*

**✍️ Google Docs: get suggestions instead of direct changes.** Add "as suggestions" to your prompt. Then nothing changes until you accept it.

**📊 Google Sheets: protect your formulas.** Each protected range can have its own editors. For example: *"Column B is for Anna and column C is for Tom. Protect them for each other."*

**🎬 Google Slides: use one template for all presentations.** Set your colours and fonts once in a presentation called "My Template". Then ask: *"Copy 'My Template' and make a presentation about our new product, and let the points come in one by one."* This also works with every theme from the Themes panel of Google Slides, if you choose it by hand in the template.

**💬 Comments: let the AI answer them.** For example: *"Answer the comments that you can answer, and resolve the ones that are done."*

## All 115 tools

Every tool tells the AI app whether it only reads or also changes something, so the app can ask you first.

<details>
<summary><b>Google Slides (17 tools)</b></summary>

<br>

| Tool | What it does |
|---|---|
| `create-presentation` | Makes a new presentation with slides, text and speaker notes |
| `get-presentation-content` | Reads text, lists, links, tables, notes, images, videos and charts |
| `get-slide-image` | Shows a slide as a picture, so the AI can check its own work |
| `add-slides` | Adds slides in the theme of the presentation |
| `duplicate-slide` | Copies a slide with everything on it |
| `move-slides` | Changes the order of slides |
| `delete-slides` | Deletes slides |
| `set-slide-text` | Changes the text of a box, shape, table cell or the notes |
| `style-slide-text` | Font, size, colours, bold, links and alignment, also for certain words |
| `find-and-replace-slides` | Finds and replaces text |
| `add-slide-objects` | Adds text boxes, shapes, images, tables, lines, YouTube videos and charts from a Google Sheet |
| `update-slide-object` | Moves, resizes and recolours an object, or changes the background of a slide |
| `delete-slide-objects` | Deletes objects from a slide |
| `set-slides-theme` | Sets the colours and fonts of the whole presentation |
| `set-slide-animations` | Adds animations and slide transitions |
| `get-slide-animations` | Lists the animations and transitions |
| `batch-update-slides` | Makes many changes in one call: groups, table rows, alt text and more |

</details>

<details>
<summary><b>Google Docs (30 tools)</b></summary>

<br>

| Tool | What it does |
|---|---|
| `create-doc` | Makes a new Doc, empty or with formatted content |
| `get-doc-content` | Reads the text of all tabs |
| `get-doc-metadata` | Shows title, dates and owners |
| `doc-ids-by-name` | Finds Docs by name |
| `rename-doc` | Renames a Doc |
| `delete-doc` | Moves a Doc to the trash |
| `add-doc-tab` | Adds a tab |
| `rename-doc-tab` | Renames a tab |
| `delete-doc-tab` | Deletes a tab |
| `append-doc-text` | Adds text at the end |
| `insert-text-at-position` | Adds text at a certain place |
| `find-text-indices` | Finds where words are |
| `find-and-replace-text-doc` | Finds and replaces text, everywhere or only one match |
| `delete-text-range` | Deletes a part of the text |
| `get-paragraph-ranges` | Finds where paragraphs start and end |
| `apply-text-style` | Bold, italic, colours, fonts and more |
| `apply-paragraph-style` | Alignment, spacing and indents |
| `set-list-style` | Bullets and numbered lists |
| `remove-all-formatting-doc` | Removes formatting |
| `get-all-custom-formatting-doc` | Reads all formatting |
| `insert-doc-hyperlink` | Adds links |
| `remove-doc-hyperlinks` | Removes links |
| `insert-table` | Adds a table, empty or with data |
| `update-table` | Changes cells, rows and columns |
| `delete-table` | Deletes a table |
| `insert-image` | Adds an image |
| `insert-page-break` | Starts a new page |
| `set-doc-header-footer` | Sets the header or footer |
| `resolve-doc-suggestions` | Accepts or rejects suggestions |
| `export-doc` | Saves a Doc as PDF, Word, TXT, HTML, RTF, ODT or EPUB |

</details>

<details>
<summary><b>Google Sheets (40 tools)</b></summary>

<br>

| Tool | What it does |
|---|---|
| `create-spreadsheet` | Makes a new spreadsheet |
| `get-spreadsheet-info` | Lists tabs, sizes and charts |
| `get-sheet-tab-content` | Reads cells, also with their formulas |
| `get-sheet-ids-by-name` | Finds spreadsheets by name |
| `rename-spreadsheet` | Renames a spreadsheet |
| `delete-spreadsheet` | Moves a spreadsheet to the trash |
| `share-spreadsheet` | Shares it with people |
| `unshare-spreadsheet` | Stops sharing it with people |
| `add-sheet-tab` | Adds a tab |
| `rename-sheet-tab` | Renames a tab |
| `duplicate-sheet-tab` | Copies a tab in the same spreadsheet |
| `copy-sheet-tab` | Copies a tab to another spreadsheet, also with its protection |
| `delete-sheet-tab` | Deletes a tab |
| `append-sheet-tab-row` | Adds rows at the end |
| `add-sheet-tab-content` | Adds rows to a range |
| `update-sheet-tab-content` | Overwrites a range |
| `update-ranges` | Changes several ranges |
| `clear-ranges` | Empties ranges |
| `delete-row` | Deletes rows |
| `insert-column` | Adds a column |
| `delete-column` | Deletes columns |
| `functions` | Writes formulas such as SUM and AVERAGE |
| `add-chart` | Adds a chart |
| `sort-sheet` | Sorts rows |
| `filter-sheet` | Filters rows |
| `add-conditional-formatting` | Colours cells by a rule |
| `clear-all-conditional-formatting` | Removes these rules |
| `custom-cell-formatting` | Fonts, colours, number formats and more |
| `clear-all-custom-cell-formatting-sheet` | Removes cell formatting |
| `merge-cells` | Merges cells |
| `unmerge-cells` | Splits merged cells |
| `set-height-width` | Sets row heights and column widths |
| `freeze-rows-columns` | Freezes rows and columns |
| `unfreeze-rows-columns` | Unfreezes them |
| `insert-link-sheet-tab` | Adds a link to a cell |
| `protect-cells` | Protects ranges, each with its own editors |
| `get-protected-ranges` | Lists protected ranges and who can edit them |
| `update-protected-ranges` | Changes a protection |
| `remove-protected-ranges` | Removes a protection |
| `batch-update-sheet` | Makes many changes in one call: dropdown lists, hidden rows and more |

</details>

<details>
<summary><b>Google Drive, comments and account (28 tools)</b></summary>

<br>

| Tool | What it does |
|---|---|
| `search-drive-files` | Searches your Drive |
| `read-drive-file` | Reads PDF, Word, Excel, PowerPoint, images, text and code |
| `create-drive-file` | Makes a text file |
| `update-drive-file` | Renames, stars or locks a file |
| `copy-drive-file` | Copies a file with a new name |
| `duplicate-drive-file` | Copies a file in the same folder |
| `move-drive-file` | Moves a file |
| `delete-drive-file` | Moves a file to the trash |
| `get-drive-file-metadata` | Shows details of a file |
| `list-file-versions` | Lists old versions |
| `create-drive-folder` | Makes a folder |
| `copy-drive-folder` | Copies a folder with everything in it |
| `move-drive-folder` | Moves a folder |
| `delete-drive-folder` | Moves a folder to the trash |
| `get-drive-folder-ids-by-name` | Finds folders by name |
| `get-drive-folder-content-by-id` | Lists what is in a folder |
| `list-shared-drives` | Lists shared drives |
| `get-drive-shared-with-me` | Lists files that others shared with you |
| `get-drive-file-permissions` | Shows who has access |
| `update-drive-file-permissions` | Changes the access of a person |
| `remove-drive-file-access` | Removes the access of a person |
| `set-drive-link-permission` | Sets who can use the link |
| `get-drive-storage-quota` | Shows used and free space |
| `list-comments` | Lists comments with their place and replies |
| `add-comment` | Comments on a file, words, a cell, a slide or an object |
| `reply-to-comment` | Answers, resolves or reopens a comment |
| `delete-comment` | Deletes a comment |
| `my-google-account` | Shows which account is logged in |

</details>

## Privacy and security

- **Your files go from Google to your computer, and from there to the AI app you use.** What a tool reads becomes part of your chat, so the privacy rules of that AI app apply.
- **The login stays on your computer**, in the file `.google-workspace-mcp/auth.json` in your home folder. Treat it like a password: who has this file can use your Drive.
- **The app asks for access to your whole Drive.** It needs that to open files that it did not create itself. It can't read your Gmail, Calendar or Contacts.
- **To log out for good**, remove the app in [your Google account](https://myaccount.google.com/connections) and delete the folder `.google-workspace-mcp`.
- **The code is public.** You can read it and build the app yourself.

## FAQ

### How do I connect Claude to Google Drive, Docs, Sheets and Slides?

Download the app, start it once and log in with Google. Then restart Claude Desktop, or run one command for Claude Code. The [quick start](#quick-start) shows each step.

### Is it free?

Yes. It is open source under the MIT license.

### Can Claude make animations in Google Slides?

Yes, with this server. The tool saves the presentation again with the animations in it. The link stays the same. Comments also stay, but some may lose their place on the slide.

### Can it use a theme from the Themes panel of Google Slides?

Not directly, because Google's API has nothing for it. Choose the theme once by hand in a [template](#tips) and let the AI copy that.

### Why does Google say that it hasn't verified this app?

Google's check needs a website on an own domain, and for full Drive access possibly a security test every year. That is a lot for a free project by one person. For apps without this check, Google also allows only 100 users in total. If the login no longer works for new users one day, [use your own Google client](#build-it-yourself).

### Does it work with Gmail or Google Calendar?

No. It is made for Drive, Docs, Sheets and Slides.

### Can I use several Google accounts?

One at a time. To change it, open http://localhost:20251/auth and log in with the other account.

### Does it run on Linux or on a Mac with an Intel chip?

There is no ready app for them. You can try to [build it yourself](#build-it-yourself), but I have not tested that.

## Build it yourself

With your own Google client, you don't depend on mine, and the limit of 100 users doesn't matter to you. You need Node.js 26 and Git.

**1. Make a Google client**

1. Make a project in the [Google Cloud Console](https://console.cloud.google.com/).
2. Turn on the APIs for Drive, Docs, Sheets and Slides.
3. Set up the OAuth consent screen, and add the scope `https://www.googleapis.com/auth/drive`.
4. Create an OAuth client of the type **Desktop app**.

While your project is in the status *Testing*, Google ends each login after 7 days. Set it to *In production* to avoid that.

**2. Get the code**

```bash
git clone https://github.com/chayan-1906/Google-Workspace-MCP.git
cd Google-Workspace-MCP
npm install
```

**3. Put in your client**

Write your client ID into `src/config/config.ts`:

```ts
export const CLIENT_ID = "your-client-id.apps.googleusercontent.com";
```

Make the file `src/config/clientSecret.ts` with your secret. Git ignores this file:

```ts
export const CLIENT_SECRET = "your-client-secret";
```

**4. Start or build it**

```bash
npm run dev       # start it from the code
npm run package   # build the app into the folder dist
```

On a Mac you get the Mac app, and on Windows the Windows app.

**Made with** TypeScript, the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), [googleapis](https://github.com/googleapis/google-api-nodejs-client) and [Zod](https://zod.dev/).

## Contributing

Ideas, bugs and pull requests are welcome. Please [open an issue](https://github.com/chayan-1906/Google-Workspace-MCP/issues) and tell what you asked, what happened and what you expected. Leave out private content of your files.

**If this saves you time, please give it a ⭐.** It helps other people find it.

## License

[MIT](LICENSE) © Padmanabha Das

<sub>This project is not made or supported by Google or Anthropic. Google Workspace, Google Drive, Google Docs, Google Sheets and Google Slides are trademarks of Google LLC.</sub>
