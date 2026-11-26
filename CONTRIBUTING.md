# Contributing to Papeliz

Thank you for helping make Papeliz better. Bug reports, ideas, code and documentation are all welcome.

## Before your first pull request: sign the CLA

Papeliz is owned by Natad Corporation, and every contribution is assigned to it under the
[Papeliz Contributor License Agreement](.github/CLA.md). A pull request can only be accepted once every author in it
has signed. Each pull request is checked automatically by the `license/cla` status check.

**How to sign (under a minute):**

1. Open <https://papeliz.com/papeliz-app/cla>
2. Sign in with your GitHub account and agree.

Already opened a pull request? Sign, then choose **recheck** in the CLA bot's comment, or push a new commit. Each
commit's author email must be [linked to your GitHub account](https://github.com/settings/emails).

Opening a pull request, or ticking the agreement box in it, also counts as agreeing to the CLA. A pull request isn't
accepted until the box is ticked and the `license/cla` check passes.

## How to contribute

- **Found a bug or have an idea?** Open an [issue](https://github.com/Papeliz/Papeliz-App/issues). For a bug, say
  what you did, what you expected, what happened, and your browser or platform; a screenshot or short recording helps.
  For an idea, describe the problem it solves.
- **Want to fix or improve something?** Open a pull request, as below. For anything bigger than a small fix, open an
  issue first so it's agreed before you build it.

## Making a pull request

1. **Set up.** You need [Node.js](https://nodejs.org) 24 LTS and [pnpm](https://pnpm.io) (`corepack enable` sets up
   the version in `package.json`).

   ```bash
   pnpm install
   node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs --install-git-hook
   pnpm webapp:dev
   ```

   The second line installs the Git pre-commit hook, which strips metadata from pictures and checks comments before
   each commit. The app opens at `http://127.0.0.1:14201`.
2. **Make your change** on a branch from `main`. Add or update tests where it makes sense.
3. **Check it locally:**

   ```bash
   pnpm webapp:test
   pnpm webapp:typecheck
   pnpm webapp:lint
   ```

   For changes to what you see, also run the browser tests:
   `pnpm webapp:browser-test --project=msedge --project=msedge-desktop`.
4. **Open a pull request to `main`** with a clear title saying what it changes, and fill in the checklist.
5. **Review.** A maintainer reviews it once the `license/cla` check passes. Papeliz-App is published from Natad
   Corporation's own repository, so pull requests aren't merged here directly: an accepted change is applied there,
   with you as the commit's author, and appears here in the next update. The pull request is then closed with a link
   to that commit.

## Ground rules

- **Notes stay plain Markdown** in the user's own folder or browser.
- **No server sees a user's notes or keys.** The AI Assistant calls the provider the user picked, straight from their
  device, with their own key. No analytics or tracking on notes.
- **The user decides how AI edits land.** In **Review Changes**, the default, every AI edit is a proposal the user
  accepts or rejects. With **Bypass Permission** on, edits apply at once. Either way, deleted notes go to the vault's
  `.trash/` folder, never straight off the disk.
- **Pictures carry no metadata.** The pre-commit hook strips it; to strip a picture by hand, run
  `node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs <file or folder>`.
- **Comments say what the code does and why,** in plain words.
- **Names say exactly what they are,** such as `vaultNoteRelativePath` rather than `path`.
- **Only submit work you have the right to assign** under the CLA. Name any third-party code and its license in your
  pull request.
- **Review AI-generated code yourself** before you submit it, and make sure it does what the pull request says.

## Reporting a security issue

Please don't open a public issue for a security problem. Email **adam@papeliz.com** with the details and steps to
reproduce it, and you'll get a reply before anything is made public.

## Community

Questions, ideas and showing how you use Papeliz: [papeliz.com/community](https://papeliz.com/community/).
