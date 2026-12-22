# Ready-made UniFi layouts

**Why.** Building every device's port layout by hand is work the user shouldn't
have. Built-in templates are generic: a real UniFi Pro Max 24 has one row of 24,
with its uplinks labelled 25 and 26. Approved in chat: start with UniFi, other
brands a few models at a time later.

## What it does
1. **Nearly 50 UniFi rack models** ship as built-in templates: switches, Dream
   Machines, gateways, recorders and power gear, front and back. Each block sits
   where it does on the device and ports have the numbers printed on it.
2. **Pick by model.** Adding a device has a Model search ("pro max 24");
   choosing one sets the type, height and ports. The layout editor's common
   layouts and the Templates page group them under their brand.
3. **Imports.** A new device from an integration whose model is recognised gets
   its layout at once. A device that's already there is never changed by itself;
   its page says "Rackpath knows this model: use its layout", which opens the
   layout editor with it filled in. Nothing changes until Save, which lists
   anything it would remove, as always.

## Rules
- Positions come from looking at the maker's pictures and drawings. No pictures
  or texts are copied. Facts were cross-checked with the NetBox device type
  library (public domain, CC0); where they differ, the maker's own drawing wins.
- A model with no trustworthy picture of a side is left out, not guessed
  (US-16-150W, US-16-XG and UXG-Pro: no picture of the back).
- The drawing has 48 columns a face: a block starts at its true column, ports
  inside it are a column each, so gaps between blocks are wider than in reality.
- UniFi reports short codes (USPM24P); they are recognised, and shown as the
  name people know (USW-Pro-Max-24-PoE).
- Devices without a type match, with ports, a template or a rack space keep
  what they have.

## Approaches considered
- **Models drawn one by one (chosen):** right in detail, slower to extend.
- **Import the whole NetBox library:** thousands of models, but it has no
  positions, so every layout would be a guess.
- **Only the models the user owns:** quickest, but the next purchase means
  drawing by hand again.
