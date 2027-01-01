---
"@cuatoi/web-agent-whisper": minor
"@cuatoi/web-agent-core": minor
"@cuatoi/web-agent-lit": minor
---

Add the `kokoro` option to `agentVoice()`: the agent speaks with the Kokoro model in a worker, with
every file from your own web server. The system voice speaks when the model cannot load. Add
`progress` to `AttachmentProviderView`; `@cuatoi/web-agent-lit` draws it as a thin ring around the
provider's button. The default of `kokoro` is `false`.
