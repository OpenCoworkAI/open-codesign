---
"@open-codesign/shared": patch
"@open-codesign/providers": patch
"@open-codesign/desktop": patch
---

Fix three high-severity config migration, Codex OAuth sign-out, and cross-design prompt race bugs:

- Materialize all 8 legacy non-shortlist v1/v2 providers (`google`, `groq`, `cerebras`, `xai`, `mistral`, `amazon-bedrock`, `azure-openai-responses`, `vercel-ai-gateway`) as editable v3 entries during migration so upgraded configs no longer fail `CONFIG_SCHEMA_INVALID`.
- Guard `CodexTokenStore` reads, writes, clears, and in-flight token refreshes with a monotonic `sessionGeneration` and serialized `writeQueue` unlink so sign-out cannot be reversed by an in-flight refresh and stale `invalid_grant` failures cannot wipe a newer login.
- Scope `sendPrompt` auto-rename, `previousSource` resolution, and post-await UI/attachment state resets to the originating design ID so switching designs during chat history loading cannot contaminate another design.
