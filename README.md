<p align="center">
  <a href="https://papeliz.com">
    <img src="branding/social-banner/papeliz-social-banner-2400x1260.png" alt="Papeliz: Making Notes Simple." width="100%" />
  </a>
</p>

<h1 align="center">Papeliz - Making Notes Simple.</h1>

<p align="center">
  Papeliz is a Free, Open-Source Markdown Editor for building your Personal Knowledge Base, with a built-in AI Assistant that works with your Preferred AI Provider and support for creating and importing Workflow Templates for Coding and AI Agents.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0064D4.svg" alt="License: MIT" /></a>
  <a href="https://papeliz.com"><img src="https://img.shields.io/badge/website-papeliz.com-0064D4.svg" alt="Website: papeliz.com" /></a>
  <a href="https://app.papeliz.com/"><img src="https://img.shields.io/badge/app-live-2EA043.svg" alt="App: live" /></a>
  <a href="https://x.com/GetPapeliz"><img src="https://img.shields.io/badge/%40GetPapeliz-000000.svg?logo=x&amp;logoColor=white" alt="Papeliz on X: @GetPapeliz" /></a>
  <a href="https://x.com/AdamNatad"><img src="https://img.shields.io/badge/%40AdamNatad-000000.svg?logo=x&amp;logoColor=white" alt="Adam Natad on X: @AdamNatad" /></a>
</p>

<p align="center">
  <a href="https://youtu.be/I-rF_Y-SpHY"><strong>Watch the Demo</strong></a>&nbsp;&nbsp;&nbsp;-&nbsp;&nbsp;&nbsp;<a href="https://papeliz.com"><strong>Website</strong></a>&nbsp;&nbsp;&nbsp;-&nbsp;&nbsp;&nbsp;<a href="https://papeliz.com/download/"><strong>Download</strong></a>&nbsp;&nbsp;&nbsp;-&nbsp;&nbsp;&nbsp;<a href="https://app.papeliz.com/"><strong>Launch the Web App</strong></a>
</p>

<p align="center">
  <a href="#coming-soon"><img src="docs/images/papeliz-readme-neon-self-host-button.svg" alt="1-Click Self-Hosting on Neon: Coming Soon" height="40" /></a>
</p>

## Contents

- **[Get Papeliz](#get-papeliz)**
- **[Coming Soon](#coming-soon)**
- **[Screenshots](#screenshots)**
- **[Run Locally](#run-locally)**
- **[Code Structure](#code-structure)**
- **[Tests](#tests)**
- **[Deployment](#deployment)**
- **[Technical Notes](#technical-notes)**
- **[Contributing](#contributing)**
- **[History](#history)**
- **[Built With](#built-with)**

## Get Papeliz

**Cross-Platform** access to your Vaults on all your devices.

| Platform | Download | Status |
| --- | --- | --- |
| Web | **[Launch Web App](https://app.papeliz.com/)** | 🟢 Available |
| Windows | **[Microsoft Store](https://apps.microsoft.com/detail/9NMJKBRZM46T)** | 🟢 Available |
| macOS | Mac App Store or Direct Download | Coming Soon |
| Linux | Flathub | Coming Soon |
| Android | Google Play | Coming Soon |
| iOS and iPadOS | App Store | Coming Soon |
| HarmonyOS | AppGallery | Coming Soon |

## Coming Soon

Papeliz Version 2 is currently in development, introducing a fully native architecture, expanded capabilities, and greater flexibility in how you build and manage your Personal Knowledge Base.

| Feature | Description | Status |
| --- | --- | --- |
| 🧱 Version 2 | Rebuilt from the ground up with a shared Rust Core and native applications designed for faster startup, improved performance, and lower memory consumption across supported platforms. | 🟠 In Development |
| 📁 Bases | Create, manage, and organize structured data within your Vaults using customizable Table and Card Views. | 🟠 In Development |
| 🎨 Canvas | Visually map out your ideas, connect your thoughts, and organize information on an interactive Canvas that links directly to your Notes. | 🟠 In Development |
| 🕸️ Graph | Explore relationships and connections between your Notes through interactive Global and Local Graphs. | 🟠 In Development |
| 🧩 Extensions | Create your own Extensions or discover community-built Extensions, with the flexibility to enable, disable, and manage them through the Extensions Manager. | 🟠 In Development |
| 📋 Templates | Discover, share, and vote on community-created Workflow Templates hosted on GitHub, and create Vaults from your preferred Templates. | 🟠 In Development |
| 🎬 Video and Audio | Play Video and Audio directly within your Notes using Papeliz's built-in Media Player, with optional FFmpeg integration for expanded media support. | 🟠 In Development |
| 🔄 Papeliz Sync | Keep your Vaults synchronized across all your devices with optional End-to-End Encryption. | 🟠 In Development |
| 🖥️ Self-Hosted Sync | Deploy your own Papeliz Sync Server with one-click setup on Neon or host it on your preferred VPS Provider, with full control over Authentication, Storage, Sync Configuration, and Usage Limits. | 🟠 In Development |
| 🌐 Astro HTML Export | Customize and export your Vaults as static websites powered by Astro, allowing you to publish your Documentation independently on your preferred Hosting Provider, including free hosting options. | 🟠 In Development |
| 🍎 Apple Intelligence | Perform AI Agent tasks using on-device AI through Apple Intelligence on supported Apple Devices. | 🟠 In Development |
| 🤖 AI Subscription Integration | Connect and use your existing AI Subscriptions through supported providers' Official CLI tools without requiring separate API Keys. | 🟠 In Development |
| 🧠 Local LLM Hosting | Run Large Language Models directly on your device for local AI inference without relying on external AI Providers. | ⚪ Exploring for V3 |

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/papeliz-workspace-assistant-imagine.png" alt="The Papeliz Workspace featuring the sample Vault, MD View, and the built-in AI Assistant." width="100%" /><br /><sub><strong>Workspace:</strong> Organize your Vaults, work on your Notes, and collaborate with the built-in AI Assistant.</sub></td>
    <td width="50%" valign="top"><a href="https://youtu.be/I-rF_Y-SpHY"><img src="docs/images/papeliz-demo-video-thumbnail.png" alt="Papeliz Demo Video on YouTube." width="100%" /></a><br /><sub><strong>Demo:</strong> Explore Papeliz and its capabilities by <a href="https://youtu.be/I-rF_Y-SpHY"><strong>watching the Demo on YouTube</strong></a>.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-diff-to-accept.jpg" alt="The AI Assistant proposing changes to a Note with Accept and Reject options." width="100%" /><br /><sub><strong>Write:</strong> Review, accept, or reject AI-generated changes before they are applied to your Notes.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-transcribe-here.jpg" alt="Transcribe Here converting speech into written content with Accept, Reject, and Try Again options." width="100%" /><br /><sub><strong>Transcribe Here:</strong> Transform spoken ideas into organized written content directly within your Notes.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-imagine.jpg" alt="Imagine generating an image before inserting it into a Note." width="100%" /><br /><sub><strong>Imagine:</strong> Generate images using AI and insert them directly into your Notes.</sub></td>
    <td width="50%"><img src="docs/images/papeliz-readme-gallery-desktop-web-mobile.jpg" alt="Papeliz running across Desktop, Web, and Mobile devices." width="100%" /><br /><sub><strong>Cross-Platform:</strong> Access your Vaults across Desktop, Web, and Mobile.</sub></td>
  </tr>
</table>

## Run Locally

The following instructions apply to the current implementation available in this repository.

You will need **[Node.js](https://nodejs.org)** 24 LTS. The launchers available in **[`build_tools/`](build_tools/)** automatically set up **[pnpm](https://pnpm.io)** if it is not installed, install the required dependencies, and launch the application at `http://127.0.0.1:14201`.

| Action | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Start the App | `build_tools\webapp\windows\start.bat` | `build_tools/webapp/macos/start.sh` | `build_tools/webapp/linux/start.sh` |
| Build the App | `build_tools\webapp\windows\build.bat` | `build_tools/webapp/macos/build.sh` | `build_tools/webapp/linux/build.sh` |

### Launcher Options

- `--dry-run` previews the actions performed by the launcher without executing them.
- `--no-open` starts the application without automatically opening the browser.

### Manual Setup

Alternatively, you can install the dependencies and run the application directly using pnpm.

Use the pnpm version specified in the `packageManager` field of `package.json`. You can enable Corepack using `corepack enable`.

```bash
pnpm install
pnpm webapp:dev
```

The `webapp:*` scripts provide commands for building, testing, linting, and type-checking the application.

## Code Structure

The following describes the current implementation of Papeliz. The repository structure will be updated alongside the release of Version 2.

| Directory | Description |
| --- | --- |
| **[`app/web/`](app/web/)** | The core Web Application built with React and TypeScript, including the Editor, Vault Management, Export, Workflow Templates, and AI Assistant. AI Provider integrations are located in `src/modules/assistant/`. Unit Tests are located alongside their respective modules, while Browser Tests are located in `browser-tests/`. |
| **[`app/desktop/`](app/desktop/)** | The Windows application, including its native application shell and installer. |
| **[`app/mobile/`](app/mobile/)** | The Android application, including its native application shell and mobile-optimized interface. |
| **[`app/html-export-astro-site/`](app/html-export-astro-site/)** | The Astro project generated alongside HTML Exports, allowing users to customize, rebuild, and independently deploy their exported websites. |
| **[`build_tools/`](build_tools/)** | Development and Build Tools for Windows, macOS, and Linux, along with shared utilities such as Image Metadata Removal. |
| **[`docs/`](docs/)** | Technical Documentation, architecture references, and images used throughout this README. |
| **[`branding/`](branding/)** | Papeliz Branding Assets, including logos and social media banners. |

## Tests

Papeliz includes Unit Tests, Browser Tests, Type Checking, and Linting to help maintain code quality and application reliability.

| Test | Command |
| --- | --- |
| Unit Tests | `pnpm webapp:test` |
| Browser Tests using Microsoft Edge | `pnpm webapp:browser-test --project=msedge --project=msedge-desktop` |
| Type Checking | `pnpm webapp:typecheck` |
| Linting | `pnpm webapp:lint` |

- **Browser Tests** launch an independent instance of the application using a fresh Microsoft Edge browser profile. The `msedge-desktop` project tests the application in its Windows build configuration.
- Running `pnpm webapp:browser-test` without specifying a project also includes the Firefox and WebKit test projects, which require their respective browsers to be installed through the test runner.

## Deployment

The Papeliz Web App is distributed as static files and can be deployed to any compatible Static Hosting Provider without requiring a dedicated application backend.

### Build the Web App

```bash
pnpm webapp:build
```

The compiled application is generated in `app/web/dist/` and is intended to be served from the root of its own domain or subdomain.

### Security Headers

The build also generates `app/web/dist/_headers`, which contains the application's Content Security Policy (CSP).

Configure your Hosting Provider to serve the same security headers across all application assets, including Background Workers, to preserve the application's security policies.

## Technical Notes

- **Open and Portable Vaults.** A Vault is simply a folder containing standard Markdown (`.md`) files. Your Notes remain accessible across Papeliz applications and other compatible Markdown Editors without proprietary file formats or vendor lock-in.

- **Client-Side Architecture.** The core Papeliz application runs locally on your device without requiring a dedicated application backend. The Web App is served as static files, while the Desktop and Mobile Apps run locally.

- **Direct AI Provider Integration.** The built-in AI Assistant communicates directly with your Preferred AI Provider using your own API Key through its OpenAI-compatible `/chat/completions` endpoint. Requests are not routed through Papeliz servers.

- **AI Subscription Integration.** Papeliz for Windows supports existing AI Subscriptions through supported providers' Official CLI tools, allowing you to use your existing subscription without requiring a separate API Key or additional API credits, subject to your provider's subscription terms and usage limits.

- **Secure Markdown Rendering.** Markdown content is sanitized before rendering, with a strict Content Security Policy (CSP) providing an additional layer of protection against unauthorized script execution.

For more information about the architecture and implementation, see **[How Papeliz Is Built](https://github.com/Papeliz/Papeliz-App/blob/main/docs/how-papeliz-is-built.md)**.

To learn more about how Papeliz handles your Notes, API Keys, and personal data, see our **[Privacy Policy](https://papeliz.com/privacy/)**.

## Contributing

Papeliz welcomes contributions from the Open-Source Community, whether through Bug Reports, Feature Suggestions, Documentation Improvements, or Pull Requests.

Before contributing, please review our **[Contributing Guide](CONTRIBUTING.md)** for development setup instructions, coding guidelines, and the contribution process.

- All contributions are assigned to Natad Corporation under the **[Contributor License Agreement (CLA)](https://github.com/Papeliz/Papeliz-App/blob/main/.github/CLA.md)**, which must be signed once using your GitHub account at **[papeliz.com/papeliz-app/cla](https://papeliz.com/papeliz-app/cla)** before contributing.

- **Security Vulnerabilities.** Report them privately to [**adam@papeliz.com**](mailto:adam@papeliz.com), not in public GitHub Issues.

- **Community and Discussions.** Share ideas, ask questions and suggest features at [**papeliz.com/community**](https://papeliz.com/community/).

## History

Papeliz originated at the **Meta Global AI Developer Hackathon 2026**.

- **The first MVP was built in under 24 hours.** **[Adam Natad](https://papeliz.com/adam-natad/)** built the initial version of Papeliz from scratch, introducing a Web-Based Markdown Editor with a built-in AI Assistant.

- **Throughout the Hackathon, from October 27 to November 4, 2026,** Papeliz evolved to include Plan and Write Modes, PDF, Word, and HTML Export, Workflow Templates, Transcribe Here, Imagine, End-to-End Encrypted Vaults, and applications for Windows and Android.

- **Papeliz Version 2** represents a complete architectural rebuild focused on native performance, extensibility, and expanding Papeliz beyond a traditional Markdown Editor into a Personal Knowledge Base and workspace for AI-powered workflows.

For a detailed history of releases, improvements, and changes, see the **[Changelog](CHANGELOG.md)**.

## Built With

Papeliz is built using Open-Source Technologies and Libraries. The following lists the technologies used in the current implementation.

| Project | Purpose | License |
| --- | --- | --- |
| **[Vite](https://vite.dev)** | Build Tools and Development Server | MIT |
| **[React](https://react.dev)** | User Interface | MIT |
| **[TypeScript](https://www.typescriptlang.org)** | Programming Language | Apache-2.0 |
| **[Tailwind CSS](https://tailwindcss.com)** | User Interface Styling | MIT |
| **[CodeMirror](https://codemirror.net)** | Markdown Code Editor | MIT |
| **[unified](https://unifiedjs.com)** (remark, rehype) | Markdown Parsing and Rendering | MIT |
| **[Mermaid](https://mermaid.js.org)** | Diagram Rendering in MD View | MIT |
| **[docx](https://docx.js.org)** | Microsoft Word Export | MIT |
| **[PDFKit](https://pdfkit.org)** | PDF Export | MIT |
| **[bidi-js](https://github.com/lojjic/bidi-js)** | Bidirectional Text Support in PDFs | MIT |
| **[MiniSearch](https://lucaong.github.io/minisearch/)** | Full-Text Search | MIT |
| **[zustand](https://zustand.docs.pmnd.rs)** | Application State Management | MIT |
| **[Lucide](https://lucide.dev)** | Icon Library | ISC |
| **[Figtree](https://fonts.google.com/specimen/Figtree)** via **[Fontsource](https://fontsource.org)** | Application Typeface | OFL-1.1 |
| **[Charis SIL](https://software.sil.org/charis/)** and **[Noto Sans](https://fonts.google.com/specimen/Noto+Sans)** via Fontsource | Serif Typography and Multilingual Script Support in PDFs | OFL-1.1 |

---

<p align="center">Made with ❤️ by <a href="https://papeliz.com/adam-natad/"><strong>Adam Natad</strong></a></p>

<p align="center">Copyright © 2026 <a href="https://natad.ai/"><strong>Natad Corporation</strong></a></p>
