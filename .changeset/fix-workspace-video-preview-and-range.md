---
"@open-codesign/desktop": patch
"@open-codesign/exporters": patch
---

Support relative workspace media in the main preview canvas by injecting the `workspace://<designId>/` base href into `PreviewSlot`, add RFC 9110 single-range `206 Partial Content` (`Accept-Ranges: bytes`, `416 Range Not Satisfiable`) responses to the `workspace://` protocol handler for smooth `<video>` looping and seeking, and map `.mp4`, `.webm`, `.mp3`, `.ogg`, `.wav`, and `.avif` MIME types when inlining workspace assets during HTML export.
