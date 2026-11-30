# Papeliz Microsoft Store listing

The pictures for Papeliz for Windows' listing in the Microsoft Store: eight screenshots of the app's own screens, the
logos, poster art and super hero art made from the app tile in `branding/logo/svg/`, and the trailer's thumbnail and
captions.

```text
branding/microsoft-store/
├── README.md
├── screenshots/    3840 × 2160 each, light theme except the last
│   ├── papeliz-microsoft-store-screenshot-01-md-view-with-outline.png   a plan note in MD View, with the file list
│   │                                                                    and the note's Outline
│   ├── papeliz-microsoft-store-screenshot-02-md-code.png                meeting notes in MD Code, the Markdown itself
│   ├── papeliz-microsoft-store-screenshot-03-assistant-ask.png          the AI Assistant's Ask, answering from the
│   │                                                                    whole vault with links to its notes
│   ├── papeliz-microsoft-store-screenshot-04-assistant-write.png        Write proposing a change to the plan, as a
│   │                                                                    diff to accept or reject
│   ├── papeliz-microsoft-store-screenshot-05-assistant-plan.png         a Plan card with steps to edit before Build
│   ├── papeliz-microsoft-store-screenshot-06-diagram-and-table.png      MD View with a Mermaid diagram and a table
│   ├── papeliz-microsoft-store-screenshot-07-start-screen.png           the start screen: Recent Vaults, New Vault,
│   │                                                                    Open Vault and Open File
│   └── papeliz-microsoft-store-screenshot-08-dark-theme.png             a reading list in MD View, dark theme
├── logos/
│   ├── papeliz-microsoft-store-box-art-2160.png               1 : 1 box art, 2160 × 2160: the app tile filled edge
│   │                                                          to edge
│   ├── papeliz-microsoft-store-app-tile-icon-300.png          1 : 1 app tile icon, 300 × 300, the same tile
│   ├── papeliz-microsoft-store-app-tile-icon-150.png          the same at 150 × 150
│   ├── papeliz-microsoft-store-app-tile-icon-71.png           the same at 71 × 71
│   ├── papeliz-microsoft-store-poster-art-1440x2160.png       9 : 16 poster art, 1440 × 2160: the white app tile,
│   │                                                          "Papeliz" and "Making Notes Simple." on the Papeliz blue
│   └── papeliz-microsoft-store-super-hero-art-3840x2160.png   16 : 9 super hero art, 3840 × 2160: the white app tile
│                                                              alone on the Papeliz blue, a little above the middle,
│                                                              with no text and nothing in the bottom third
├── trailer/
│   ├── papeliz-microsoft-store-trailer-thumbnail-1920x1080.png    the trailer's thumbnail, 1920 × 1080: its opening
│   │                                                              title card, with no caption
│   └── papeliz-microsoft-store-trailer-captions-en-us.vtt         the trailer's ten captions as WebVTT, with the times
│                                                                  they show
└── source/
    ├── papeliz-microsoft-store-screenshots-render.mjs   renders the screenshots
    ├── papeliz-microsoft-store-logos-render.mjs         renders the logos and the poster art
    └── papeliz-microsoft-store-screenshot-vaults/       the vaults the screenshots show, one folder each, in Markdown
```

No file carries metadata.

## Which one goes where

- **Screenshots** (Desktop): all eight, in their numbered order.
- **Store logos**: the box art as the 1 : 1 box art, the 300, 150 and 71 pixel tiles as the 1 : 1 app tile icons, and
  the poster art as the 9 : 16 poster art. The store rounds or crops the square ones itself, so they fill the square,
  as the full-bleed PNGs in `branding/logo/png/` do.
- **Super hero art**: the super hero art as the 16 : 9 Super hero art. The store shows trailers at the top of the
  listing only when this picture is there, and shows it once they finish.
- **Trailer**: the trailer video, with the thumbnail as its thumbnail and the captions file as its closed captions.

## The trailer

A narrated trailer of 52.9 seconds: the opening title card, then the screenshots above with a slow push toward what
each line talks about, then a closing card with papeliz.com. The captions are burned into the picture and also given as
the WebVTT file. The video itself is kept outside the repository because of its size; it is an MP4 at 1920 × 1080 and
30 frames a second, H.264 High profile with AAC stereo sound, made to the store's trailer rules and carrying no
metadata.

## The screenshots

They are the real app, built the way Papeliz for Windows builds it, so its window buttons and desktop words show. Only
its native side is stood in, with the one the browser tests use
(`app/web/browser-tests/papeliz-desktop-platform-browser-test-entry.ts`): a disk kept in memory, holding the vaults in
`source/papeliz-microsoft-store-screenshot-vaults/` at `D:\Notes\`. It is a production build, so no developer tool is in
it, and the build is checked for the eye previewer before any picture is taken.

The AI Assistant runs on a Custom provider at a made-up address, which the script answers with short replies of its
own. Every other request that would leave the computer is refused, so no API key, provider or outside network is used.
Settings is closed before each picture, so no key shows.

## Rebuilding

From the repository root, with the workspace installed (`pnpm install`) and Edge on the machine. The screenshot script
builds the app into `branding/microsoft-store/build/` (Git ignores it) and serves it on `127.0.0.1:14441` while it
runs; `--port` picks another port, `--skip-build` uses the last build, and `--only` renders some of the pictures, by
the name after `papeliz-microsoft-store-screenshot-`, such as `--only 01-md-view-with-outline`. Then strip the new
pictures and check them:

```text
node branding/microsoft-store/source/papeliz-microsoft-store-screenshots-render.mjs
node branding/microsoft-store/source/papeliz-microsoft-store-logos-render.mjs
node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs branding/microsoft-store
node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs branding/microsoft-store --check
```

The poster art is set in Figtree, the social banner's font, which the logos script reads from `app/web`'s packages.
