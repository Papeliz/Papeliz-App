<p align="center">
  <a href="https://papeliz.com">
    <img src="branding/social-banner/papeliz-social-banner-2400x1260.png" alt="Papeliz: Making Notes Simple." width="100%" />
  </a>
</p>

<h1 align="center">Papeliz - Making Notes Simple.</h1>

<p align="center">
  Papeliz is a Free, Open-Source Markdown Editor for Building your Personal Knowledge Base, with a built-in AI
  Assistant that works with your Preferred AI Provider, as well as the ability to create and import Workflow Templates
  for Coding and AI Agents.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0064D4.svg" alt="License: MIT" /></a>
  <a href="https://papeliz.com"><img src="https://img.shields.io/badge/website-papeliz.com-0064D4.svg" alt="Website: papeliz.com" /></a>
  <a href="https://app.papeliz.com/"><img src="https://img.shields.io/badge/app-live-2EA043.svg" alt="App: live" /></a>
</p>

<p align="center">
  <a href="https://papeliz.com"><strong>Website</strong></a> ·
  <a href="https://app.papeliz.com/"><strong>Launch the App</strong></a> ·
  <a href="https://papeliz.com/help/"><strong>Help</strong></a> ·
  <a href="CHANGELOG.md"><strong>Changelog</strong></a>
</p>

<p align="center">
  <img src="docs/images/papeliz-workspace-assistant-imagine.png" alt="The Papeliz workspace: the sample vault's notes, a note in MD View, and the AI Assistant open on Imagine." width="100%" />
</p>

## Contents

- [Get started](#get-started)
- [Why Papeliz](#why-papeliz)
- [Features](#features)
- [Screenshots](#screenshots)
- [Demo video](#demo-video)
- [AI providers](#ai-providers)
  - [How Plan and Build work](#how-plan-and-build-work)
- [Workflow Templates](#workflow-templates)
- [Help and documentation](#help-and-documentation)
- [Run it locally](#run-it-locally)
- [Code layout](#code-layout)
- [Deploying](#deploying)
- [Tests](#tests)
- [Technical notes](#technical-notes)
- [FAQ](#faq)
- [Contributing](#contributing)
- [History](#history)
- [Built with](#built-with)
- [Team and acknowledgements](#team-and-acknowledgements)

## Get started

- **On the web:** open [app.papeliz.com](https://app.papeliz.com/) in any modern browser. Nothing to install, no
  sign-up.
- **On Windows and Android:** get Papeliz from [papeliz.com/download](https://papeliz.com/download/). Papeliz for
  Windows comes from the [Microsoft Store](https://apps.microsoft.com/detail/9NMJKBRZM46T), in the Store app or with
  Microsoft's [Papeliz Installer](https://get.microsoft.com/installer/download/9NMJKBRZM46T), and the Store keeps it up
  to date. Papeliz for Android is coming to Google Play.
- **Help:** guides for every part of the app at [papeliz.com/help](https://papeliz.com/help/).

| Browser | Support |
| --- | --- |
| Chrome, Edge (103 and later) | Open real folders on your disk, or keep a vault in the browser |
| Firefox (113 and later), Safari (16.4 and later), phones | Keep vaults in the browser, with backups |

**Try it in 60 seconds:**

1. Open **[app.papeliz.com](https://app.papeliz.com/)**.
2. Choose **Templates** and start a vault from **P1-Workflow**, a workflow template for coding agents, or choose
   **Try Sample**.
3. Open the gear's **AI Provider**, pick your provider and paste your key.

Then try:

- **Plan, then Build.** In the AI Assistant, choose **Plan** and describe a change. Edit the steps on the plan card,
  then press **Build**: the assistant moves to Write and proposes each step as a diff you accept or reject.
- **Ask across the vault.** Choose **Ask** and ask what's left to do. The answer cites your notes as links.
- **Talk instead of typing.** Press the mic in the chat box and say your next step.
- **Imagine.** Draw a picture in the shape you pick and put it in a note. **Describe Picture** then writes its alt
  text.

## Why Papeliz

**See what your AI agent did, and why.** In agentic workflows, an agent's plans, changes and decisions end up
scattered, so it's hard to audit its work. Papeliz is a Personal Knowledge Base you fully own, and that your AI agent
workflow follows: its rules, tasks and decisions live in your Vault as plain Markdown you can open and edit at any
time.

- **Workflow Templates** give your coding agents those rules, tasks and decisions as Markdown you can read and edit.
  Templates like P1-Workflow keep a changelog and a decisions log your agents write to.
- **The AI Assistant shows its work:** a plan you can edit before it starts, each step as it runs, and every change as
  a diff you Accept, or applied at once when you switch on **Bypass Permission**.
- **Every conversation and every plan is saved in your Vault** as a note, linked to the notes it touched.

**Your notes stay yours.** They're plain Markdown files in a folder you own,
[End-to-End Encrypted](https://papeliz.com/help/end-to-end-vaults/) if you want, and your API key goes only from your
device to the provider you choose.

**Who it's for:** software engineers working with coding agents, who plan with AI and review every change as a diff
before an agent acts on it. Papeliz also serves students and writers building a knowledge base, and people who would
rather speak than type.

## Features

Every model call goes to the provider you pick, with your own key.

**AI Assistant**

- **Ask, Plan or Write:** look things up, get a plan you can save or build, or let it propose changes. Building a plan
  moves the assistant to Write. [Help: chat with the assistant](https://papeliz.com/help/chat-with-the-assistant/).
- **It asks before guessing:** up to four questions on one card; pick an answer or write your own, then Next.
- **Steer it while it answers,** or queue your next message, and choose how much effort it spends.
- **Add files and pictures** to the chat.
- **Suggest Links and Suggest Tags:** wikilinks and tags across your notes, as diffs.
- **Rewrite, Shorter, Fix Grammar and Translate** a selection in place.
- **You choose how edits land:** in **Review Changes**, the default, each edit arrives as a diff you accept or reject;
  with **Bypass Permission** on, edits apply at once. Deleted notes go to the vault's `.trash/` folder either way, and
  your saved chats are never touched.
- **Usage and cost:** tokens and cost for each model you use.

**Voice**

- **A one-press mic** in every assistant box puts what you say into the message.
- **Transcribe** turns a recording or an audio file into text, with speaker labels, and the assistant writes it up
  into your note.

**Imagine**

- **Talk a picture over** with the assistant, **draw it** in the shape you pick, keep every picture in a gallery, and
  put one in a note.
- **Edit Picture** changes a picture as you ask, and **Describe Picture** writes its alt text.
- **Remove Metadata,** on by default, takes a picture's metadata out in your browser before it's saved.

**Write and organize**

- **MD Code and MD View behind one switch:** raw Markdown with syntax colors and line numbers, or the rendered note
  you can still type in.
- **Tables and diagrams:** Markdown tables and every Mermaid diagram type, in light and dark.
- **Pictures and video:** pictures from your vault or the web, `.mp4` and `.webm` videos, and YouTube links that load
  nothing until you press play.
- **Linked notes:** wikilinks (`[[note]]`), backlinks, an outline and full-text search.
- **Vaults your way:** a folder on your disk, or a vault kept in your browser that downloads as a `.zip`. Standard, or
  [End-to-end](https://papeliz.com/help/end-to-end-vaults/): encrypted on your device behind a passphrase only you
  know.
- **Focus mode** (`Ctrl+Shift+F`): only your note and a floating prompt box.

**Export**

- **Word:** an editable `.docx` per note, with its tables, callouts, footnotes, pictures and diagrams.
- **PDF:** written by Papeliz itself. Text stays searchable, links work and headings become bookmarks.
- **HTML:** one note as a web page, or several as a small website in a `.zip`.
- **Template:** share notes you choose as a template for others to start from.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-plan-card.jpg" alt="The AI Assistant in Plan: a Settings spec plan card with three steps to tick or edit, and Build and Save as Note under it, beside the Focus Timer note." width="100%" /><br /><sub><strong>Plan:</strong> a checklist you edit before anything runs.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-diff-to-accept.jpg" alt="Build running a step in Write: a proposed edit to the PRODUCT note, with Accept and Reject, beside the Focus Timer note." width="100%" /><br /><sub><strong>Build:</strong> each step in Write, every change a diff you accept.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-transcribe-here.jpg" alt="Transcribe Here in the Next steps note: the transcribed words, written up by the assistant, waiting with Accept, Reject and Try Again." width="100%" /><br /><sub><strong>Transcribe Here:</strong> speech to a clean note.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-imagine.jpg" alt="Imagine: a drawn picture, a smiling paper scroll with a sparkle, shown large over the workspace before it goes in the note." width="100%" /><br /><sub><strong>Imagine:</strong> draw a picture and put it in your note.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-contains-scripts.jpg" alt="The dialog This template contains scripts: two scripts from P1-Workflow, each with View Code, and the box I've read these scripts ticked before Continue." width="100%" /><br /><sub><strong>Contains Scripts:</strong> every script shown before the vault is made.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-desktop-web-mobile.jpg" alt="Papeliz on desktop, on the web and on a phone, side by side." width="100%" /><br /><sub><strong>Desktop, web and phone:</strong> one app on each.</sub></td>
  </tr>
</table>

## Demo video

<p align="center">
  <a href="https://youtu.be/I-rF_Y-SpHY">
    <img src="docs/images/papeliz-demo-video-thumbnail.png" alt="Watch the Papeliz demo video: The AI Markdown Editor, free and open source, beside the workspace with a plan open in MD View." width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://youtu.be/I-rF_Y-SpHY"><strong>▶ Watch the demo on YouTube</strong></a>
</p>

## AI providers

The AI Assistant works with the provider you pick under the gear's **AI Provider**. Papeliz speaks the
OpenAI-compatible API format, so one connection works with many providers: pick a preset or enter any compatible URL,
paste your key, choose a model and test it. Chat, Transcribe and Draw each have their own model choice.

| Kind | Providers |
| --- | --- |
| Hosted | Meta Model API, Claude, OpenAI, OpenRouter, Groq, Together, Fireworks, Google Gemini, DeepSeek |
| Hosted, in Papeliz for Windows | Ollama Cloud, OpenCode Zen and OpenCode Go, whose servers refuse calls from a web page |
| On your computer | Ollama, LM Studio (allow `https://app.papeliz.com` in their browser settings) |
| Anything else | Custom base URL for any OpenAI-compatible API |

Your key is stored only on your device and is sent only to the provider you picked. Step by step:
[Help: choose a provider](https://papeliz.com/help/choose-a-provider/) and
[where your API key goes](https://papeliz.com/help/where-your-key-goes/).

### How Plan and Build work

1. **Plan asks what matters.** The assistant asks up to four questions on one card, through its `askUserQuestion`
   tool, and only when they matter.
2. **It writes a checklist you edit.** The plan card's steps are yours to change or tick before anything runs.
3. **Build runs each step in Write.** Build saves the plan as a checklist note in `Plans/`. Then, for each step, the
   assistant works through the vault tools, for up to 10 rounds of tool calls:
   - to look: `searchVaultNotes`, `readVaultNote`, `listVaultNoteLinks` and `listVaultNotes`;
   - to propose: `proposeVaultNoteEdit`, `proposeVaultNoteCreate` and `proposeVaultEntriesTrash`.
4. **Every change is a diff you Accept, or applies at once.** In **Review Changes**, the default, a proposal changes
   nothing until you accept it; with **Bypass Permission** on, it applies at once. Build ticks each step in the plan's note as it finishes, with **Retry Step** and **Skip Step** when a
   step fails, and **Stop** and **Continue**.

The code: the tools in
[`papeliz-assistant-vault-tools.ts`](app/web/src/modules/assistant/papeliz-assistant-vault-tools.ts) and
[`papeliz-assistant-question-tool.ts`](app/web/src/modules/assistant/papeliz-assistant-question-tool.ts); the loop
and its limit, `papelizAssistantMaximumToolRounds`, in
[`papeliz-assistant-conversation-store.ts`](app/web/src/modules/assistant/papeliz-assistant-conversation-store.ts);
the plan's checklist in
[`papeliz-assistant-plan-document.ts`](app/web/src/modules/assistant/papeliz-assistant-plan-document.ts).

## Workflow Templates

**Workflow Templates** are vaults to start from, shared on GitHub: agent instructions, plans, specs and task lists
for coding and AI agents, or any notes you want others to start from.

| Who | What they can do |
| --- | --- |
| Anyone, free, with no account | Browse **Templates**, **Preview** every file, start a vault with **Use Template**, or add one to the vault you have open with **Import from Template** |
| Anyone, on GitHub | Publish their own template repository and share its link. **Export › Template** makes one from the notes you choose |

- **Contains Scripts:** a template with scripts or agent commands lists every one, with **View Code**, before
  anything is made. Papeliz never runs them.

**Use a Workflow Template:**

1. **Open Templates.** On the start page, choose **Templates**, just above **Synced Vaults**.
2. **Pick one,** such as **P1-Workflow** in **Featured**. Its row shows the author, the license and how many files it
   has.
3. **Preview** shows every file, read-only, and **View Code** beside a file's path shows its text, line by line.
4. **Use Template.** If the template is marked **Contains Scripts**, **This template contains scripts** lists each
   script and each command its agent settings name, with **View Code** beside each. Tick **I've read these
   scripts**, then choose **Continue**.
5. **Name the new vault,** choose **Folder Storage** or **Browser Storage**, then **Create Vault**. It opens on the
   template's first note.

**Into a vault you already have:** choose **Import** in the file list's header, then **Import from Template**.
**Import into This Vault** puts the template in a new folder named after it, at the top of the vault, and changes
nothing else.

**Make your own:** in **Export**, choose **Export as Template** and set its name, description, tags, first note and
license. Put the files from the `.zip` in a public GitHub repository, and share its link.

<table>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-templates-gallery.jpg" alt="Templates on the start page: Featured, New and Top 100, the filters All, AI Agents, Coding and Project Workflow, and P1-Workflow's row, marked Contains Scripts, with Preview." width="100%" /><br /><sub><strong>Templates:</strong> pick one from the gallery.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-template-preview.jpg" alt="Preview of P1-Workflow: its folder tree on the left and its README on the right, read-only, with View Code and Use Template." width="100%" /><br /><sub><strong>Preview:</strong> every file, read-only, before anything is made.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-contains-scripts.jpg" alt="The dialog This template contains scripts: two scripts from P1-Workflow, each with View Code, and the box I've read these scripts ticked before Continue." width="100%" /><br /><sub><strong>Contains Scripts:</strong> read each script with View Code.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-export-as-template.jpg" alt="Template Settings in Export as Template: the template's name, description, tags, first note and license, with Done." width="100%" /><br /><sub><strong>Export as Template:</strong> share your own vault.</sub></td>
  </tr>
</table>

Step by step, in Help: [start or open a vault](https://papeliz.com/help/open-a-folder/) and
[the Settings gear](https://papeliz.com/help/settings-gear/), which covers Export as Template.

## Help and documentation

[papeliz.com/help](https://papeliz.com/help/) has guides to every part of the app, with search:

- **[Getting started](https://papeliz.com/help/#getting-started):** what Papeliz is, the sample vault, starting or
  opening a vault (templates included), browser vaults, [End-to-end vaults](https://papeliz.com/help/end-to-end-vaults/),
  browser support, the Settings gear, and Sync.
- **[Writing](https://papeliz.com/help/#writing):** MD Code, MD View, switching views and locking a note, links, tags
  and properties, formatting, find and replace, text settings and theme, backlinks and the outline.
- **[Files](https://papeliz.com/help/#files):** the file list and tabs, renaming, moving and deleting, and saving and
  hidden folders.
- **[The assistant](https://papeliz.com/help/#assistant):** your own key,
  [choosing a provider](https://papeliz.com/help/choose-a-provider/),
  [chatting in Ask, Plan and Write](https://papeliz.com/help/chat-with-the-assistant/),
  [reviewing proposed edits](https://papeliz.com/help/proposed-edits/), editing a selection in place, pictures and
  speech, and focus mode.
- **[Privacy and security](https://papeliz.com/help/#privacy):** where your notes live, where your API key goes, and
  safe rendering.
- **[Reference](https://papeliz.com/help/#reference):** keyboard shortcuts, supported Markdown, troubleshooting,
  Sync's plans, and old versions.

The website: [papeliz.com](https://papeliz.com), with [Download](https://papeliz.com/download/),
[Templates](https://papeliz.com/templates/), [Changelog](https://papeliz.com/changelog/) and
[Community](https://papeliz.com/community/).

How the code fits together: [docs/how-papeliz-is-built.md](docs/how-papeliz-is-built.md).

## Run it locally

You need [Node.js](https://nodejs.org) 24 LTS and [pnpm](https://pnpm.io) (the version in `package.json`,
`packageManager`; `corepack enable` sets it up).

```bash
pnpm install
pnpm webapp:dev
```

The app opens at `http://127.0.0.1:14201`. The `webapp:*` scripts build, test, lint and type-check it.

## Code layout

| Folder | What it holds |
| --- | --- |
| [`app/web/`](app/web/) | The Papeliz app, in React and TypeScript: the editor, vaults, Export, Templates and the AI Assistant, with the provider calls in `src/modules/assistant/`. Unit tests sit beside the code, and the browser tests are in `browser-tests/`. |
| [`app/desktop/`](app/desktop/) | Papeliz for Windows: the same app in a small native shell, and its installer. |
| [`app/mobile/`](app/mobile/) | Papeliz for Android: the same app in a small native shell, with its phone layout. |
| [`app/html-export-astro-site/`](app/html-export-astro-site/) | The website project that HTML Export puts beside an exported website, to restyle it and build it again. |
| [`build_tools/`](build_tools/) | Launchers that start and build each piece on Windows, macOS and Linux, and shared tools such as the picture-metadata strip. |
| [`docs/`](docs/) | How Papeliz is built, and the pictures in this README. |
| [`branding/`](branding/) | The logo and the social banner. |

## Deploying

The app is static files, so any static host can serve it.

```bash
pnpm webapp:build
```

This builds the app into `app/web/dist/`, for the root of its own address.

- **The app's headers:** the build also writes `app/web/dist/_headers`, with the Content-Security-Policy for every
  file. Give the app's address the same headers on your host, so the app's background workers get the policy too.

## Tests

| Tests | Command |
| --- | --- |
| The app's unit tests | `pnpm webapp:test` |
| The app's browser tests, in Edge | `pnpm webapp:browser-test --project=msedge --project=msedge-desktop` |
| Type checks and lint | `pnpm webapp:typecheck` and `pnpm webapp:lint` |

- **The browser tests** start their own copy of the app and run it in the Edge installed on your computer, in a fresh
  profile. `msedge-desktop` runs it as Papeliz for Windows builds it.
- **`pnpm webapp:browser-test` on its own** also runs the Firefox and WebKit projects, which need those browsers
  installed for the test runner first.

## Technical notes

### How it's built

```mermaid
flowchart LR
  subgraph device["Your device"]
    web["Web app<br/>app.papeliz.com"]
    windows["Papeliz for Windows"]
    android["Papeliz for Android"]
    vault[("Your vault<br/>plain .md files")]
  end
  web --> vault
  windows --> vault
  android --> vault
  web -->|"your key"| provider["Your AI provider"]
  windows -->|"your key"| provider
  android -->|"your key"| provider
```

- **One app everywhere.** The web app is React and TypeScript. Papeliz for Windows and Android run the same app in a
  small native shell, so every platform shares one codebase.
- **Straight to your provider.** Requests go from the device to the provider you picked, with your own key: streamed
  chat on `/chat/completions`, and speech and pictures on the provider's own endpoints. Audio is turned into WAV on
  the device and sent in pieces.
- **Diffs, not overwrites.** A model edit is a proposal you accept, unless you switch on Bypass Permission. The same
  note open twice merges line by line, and a clash asks what to keep.

How the pieces fit together: [docs/how-papeliz-is-built.md](docs/how-papeliz-is-built.md).

### Privacy and security

- **No Papeliz server in the app.** The app is static files, with no backend, no account and no analytics on your
  notes. Only the optional Papeliz Sync uses a Papeliz account.
- **Notes stay on your device.** Papeliz reads and writes the folder you open (on the web, through the File System
  Access API). It never writes inside a vault's hidden folders, and deleted notes go to the vault's `.trash/` folder.
- **You choose what the assistant sees.** Each message shows which notes are shared with your provider, and nothing
  is sent until you send it.
- **Safe rendering.** Notes are sanitized before display, and the app ships a strict Content-Security-Policy, so a
  note can't run code in the page that holds your keys.

### Accessibility

- **Tagged PDFs.** PDF export writes tagged PDFs, with searchable text, working links and headings as bookmarks.
  [`papeliz-pdf-export-file-writer.ts`](app/web/src/modules/pdf-export/papeliz-pdf-export-file-writer.ts)
- **Alt text.** Describe Picture writes a picture's alt text, as a change you accept.
- **Keyboard.** `Ctrl+K` edits a selection with the assistant, `Ctrl+Enter` accepts the edit, and `Ctrl+Shift+F`
  turns focus mode on or off. Every shortcut is in Help's
  [Keyboard shortcuts](https://papeliz.com/help/keyboard-shortcuts/).
- **Reduced motion.** With your system set to reduce motion, the app's sliding switches, the assistant panel's tab
  underline and the mic's sound-level line stop moving.

## FAQ

**Do I need an account?** No. The web app, Papeliz for Windows and Papeliz for Android need no account and no
sign-up. Only Papeliz Sync needs a Papeliz account.

**Where are my notes kept?** On your device, never on a Papeliz server: in a folder of `.md` files you open, or in a
vault kept in the browser, which you can download as a `.zip`. Saved chats are notes too, in the vault's hidden
`.csessions` folder.

**Does Papeliz see my API key?** No. Your key is stored only on your device and goes straight from it to the provider
you picked. Papeliz has no server in between.

**Which AI providers work?** Any OpenAI-compatible API, hosted or on your own computer: see
[AI providers](#ai-providers).

**Is it free?** Yes. Every feature is free and open source under the MIT License, and Papeliz charges nothing for the
AI Assistant.

## Contributing

Issues and pull requests are welcome. Start with the [contributing guide](CONTRIBUTING.md): how to set up, check and
submit a change, and the ground rules.

- **Sign the CLA first.** Every contribution is assigned to Natad Corporation under the
  [Papeliz Contributor License Agreement](.github/CLA.md), signed once with your GitHub account:
  [papeliz.com/papeliz-app/cla](https://papeliz.com/papeliz-app/cla)
- **Security issues** go by email to adam@papeliz.com, not to a public issue.
- **Questions and ideas:** [papeliz.com/community](https://papeliz.com/community/).

## History

Papeliz began at the **Meta Global AI Developer Hackathon 2026**.

- **The MVP was built in under 24 hours.** [Adam Natad](https://papeliz.com/adam-natad/) built the first working
  Papeliz, the web app with the AI Assistant, from scratch in its first 24 hours.
- **The rest of the hackathon,** from 27 October to 4 November 2026, added Plan and Write, Export to PDF, Word and
  HTML, Workflow Templates, Transcribe Here, Imagine, End-to-End Encrypted vaults, and the native Windows and Android
  apps.
- **Every change since** is in the [changelog](CHANGELOG.md).

## Built with

| Project | Used for | License |
| --- | --- | --- |
| [Vite](https://vite.dev) | Build and dev server | MIT |
| [React](https://react.dev) | User interface | MIT |
| [TypeScript](https://www.typescriptlang.org) | Language | Apache-2.0 |
| [Tailwind CSS](https://tailwindcss.com) | Styling | MIT |
| [CodeMirror](https://codemirror.net) | MD Code | MIT |
| [unified](https://unifiedjs.com) (remark, rehype) | Parsing and rendering Markdown | MIT |
| [Mermaid](https://mermaid.js.org) | Diagrams in MD View | MIT |
| [docx](https://docx.js.org) | Word export | MIT |
| [PDFKit](https://pdfkit.org) | PDF export | MIT |
| [bidi-js](https://github.com/lojjic/bidi-js) | Right-to-left text in PDFs | MIT |
| [MiniSearch](https://lucaong.github.io/minisearch/) | Full-text search | MIT |
| [zustand](https://zustand.docs.pmnd.rs) | App state | MIT |
| [Lucide](https://lucide.dev) | Icons | ISC |
| [Figtree](https://fonts.google.com/specimen/Figtree) via [Fontsource](https://fontsource.org) | Typeface | OFL-1.1 |
| [Charis SIL](https://software.sil.org/charis/) and [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans) via Fontsource | Serif notes and other scripts in PDFs | OFL-1.1 |

Hosted on [Cloudflare Workers](https://workers.cloudflare.com) static assets.

## Team and acknowledgements

- **[Adam Natad](https://papeliz.com/adam-natad/)** made Papeliz, for [Natad Corporation](https://natad.ai/).
- **Thanks to the open-source projects** under [Built with](#built-with), whose work Papeliz stands on.

---

<p align="center">Made with ❤️ by <a href="https://papeliz.com/adam-natad/">Adam Natad</a></p>

<p align="center">Copyright © 2026 <a href="https://natad.ai/">Natad Corporation</a></p>

<p align="center"><a href="LICENSE">MIT License</a></p>
