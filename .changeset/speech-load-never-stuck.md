---
"@cuatoi/web-agent-whisper": patch
---

A speech or voice model load that stops is started again once, and then ends with the load error and Retry. The microphone shows Stop while the recording is transcribed; a press or Escape drops the recording. After the download the status line says "Starting speech model...". A transcription that gets no answer is ended: by Stop in dictation, and after 30 seconds plus three times the audio length in Live.
