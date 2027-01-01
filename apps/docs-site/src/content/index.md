---
title: Web Agent Overview
---

# Web Agent Overview

Web Agent is a browser-embeddable AI assistant. It runs as an overlay, a chat
bubble, inside your web application. Use these pages to embed it, define the
tools it can call, and change how it looks.

## What Web Agent gives you

- **An embeddable chat UI**: a floating bubble interface built with Material Design concepts through Beer CSS.
- **A framework-independent core**: the bundled widget does not include Lit. It renders `<wa-*>` custom element tags that a host can swap for its own components at build time.
- **Voice dictation**: an optional microphone button turns English speech into text in the browser.
- **Agent voice**: an optional speaker button and `say` tool speak short updates using installed local browser voices.
- **Separated packages**: the agent loop, the framework bindings and each capability live in their own package, communicate by message passing, and read their colours from theme settings you can override.

## Docs covered here

1. **[UI Element Seam](../../../../packages/web-agent-core/docs/registry.md)**: Design patterns for framework-independent, customizable rendering seams.
2. **[Architecture](./architecture.md)**: End-to-end message flow, tool-call loop, and data-source system.
3. **[Tools & Data Sources](../../../../packages/web-agent-core/docs/tools.md)**: Defining tools and wiring custom data sources.
4. **[Embedding](../../../../packages/web-agent-lit/docs/embedding.md)**: Bubble vs inline panel, programmatic mount.
5. **[Theming](./theming.md)**: CSS custom properties, Beer CSS overrides, custom element swaps.
6. **[Interactive Showcase](./showcase.md)**: Live interactive Beer CSS UI controls the agent can click, fill, select, and toggle.
7. **[Troubleshooting](./troubleshooting.md)**: Common issues and fixes.
8. **[Lit-HTML Host Binding](../../../../packages/web-agent-lit/docs/lit-html-binding.md)**: How to wire the agent embed to lit-html 1.x or 3.x using a build-time alias; the docs-site itself is the worked Lit 1 reference.
9. **[Voice dictation](../../../../packages/web-agent-whisper/docs/dictation-setup.md)**: Add a microphone button to the chat input.
10. **[Agent voice](../../../../packages/web-agent-whisper/docs/agent-voice.md)**: Let the agent speak short updates with the `say` tool and a speaker button, with the Kokoro voice from your own web server.

Use the sidebar navigation to explore these sections.
