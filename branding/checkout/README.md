# Papeliz checkout branding

The pictures and colours for the payment provider's checkout page and storefront, where people buy Papeliz Sync.
They use the app tile from `branding/logo/svg/`, the site's Figtree font and the Papeliz blues.

```text
branding/checkout/
├── README.md
├── papeliz-checkout-store-logo-52.png           the store logo at the size the provider recommends (52 × 52)
├── papeliz-checkout-store-logo-156.png          the same logo at three times the size, for sharp screens
├── papeliz-checkout-store-banner-1920x400.png   the storefront banner: the tile, "Papeliz Sync" and one line
└── source/
    └── papeliz-checkout-branding-render.cjs     the script every picture is rendered from
```

No file carries metadata.

## The settings

| Setting | Value |
| --- | --- |
| Store logo | `papeliz-checkout-store-logo-156.png` (or the 52 px copy if the provider takes only that size) |
| Store banner | `papeliz-checkout-store-banner-1920x400.png` |
| Checkout theme | Light |
| Accent colour (buttons) | `#0058bd`, the site's button blue; white text on it passes WCAG AA |
| Accent hover | `#004ca3` |
| Text colour | `#0c1320`, the site's ink. If the provider uses it for the text on buttons too, use `#ffffff` |

Set them in test mode and in live mode if the provider keeps them apart.

## Rebuilding

From the repository root, with `app/web` and `site/main` installed and Edge on the machine:

```text
node branding/checkout/source/papeliz-checkout-branding-render.cjs
node build_tools/shared/image-metadata/papeliz-strip-image-metadata.mjs branding/checkout
```
