# Voice input

Press the microphone or `mod+shift+d` on web or desktop. **Stop** lets you review the draft. **Send** finishes and submits immediately. Escape discards. Browser recording needs HTTPS or localhost. Use desktop for remote HTTP hosts.

## Choose where audio goes

Open **Settings → Voice → Transcribe with** (**Transcribe on** on mobile).

- **On device**. Mobile defaults to local recognition on iOS 26+ or Android 12+ with compatible Google speech services. Keep Android open. macOS 26+ desktop also offers Apple Speech.
- **Connected environment**. Select the machine and download a model there. The host discards audio after transcription and won't silently switch hosts. M4A needs FFmpeg on the host's `PATH`.
- **Cloud**. Configure a key or [secret](./secrets.md) on the environment. It forwards audio to OpenAI, Grok, OpenRouter or ElevenLabs.

**Clean up transcripts** sends the transcript and surrounding draft to a [text generation model](./text-generation.md), even after local dictation. Leave it off to avoid that extra request.

## Send a recording

Enable **Raw audio** for compatible models. Recordings can upload as soon as attached, skip transcription and remain in sent messages. Other models still dictate. Codex needs a CLI connection for audio. [Antigravity](./providers-antigravity.md#skills-and-attachments) allows 20 MiB per audio file. Audio-capable ACP agents receive up to 10 MiB of WAV per message.

## Troubleshooting

Under **Settings → Voice → Advanced**, use **Test microphone** for local playback, check microphone priority and choose **Models → Use model** after downloading. Add unusual terms to your dictionary. To hide the microphone turn off both transcription and raw audio, or disable **Enable dictation** on mobile.

## GPT-Live conversations

On desktop and web, open an existing thread and select the waveform beside the microphone or **Start voice mode** in the command palette. You can assign a shortcut in **Settings → Keybindings**. The microphone button still starts ordinary dictation.

GPT-Live uses the microphone selected in **Settings → Voice**. It streams audio to OpenAI over WebRTC and sends delegated requests as text to the thread’s selected agent. The agent’s reply goes back to OpenAI for a spoken summary. API charges apply, including while you wait for the agent. No screen or camera feed is sent.

You can interrupt speech by talking. Wait for a running task to finish before asking the agent to do another one. Answer pending questions and approvals on screen. **Esc**, **End voice mode**, switching threads, or the 10-minute limit ends the session. Ending voice mode leaves an already submitted task running.

The thread server needs an OpenAI project key with Live access. Use the OpenAI credential in **Settings → Voice** or, if unset, place the key in a private file at `~/.config/t3code/openai-live-key` on the server with permissions `0600`. The connection needs permission to manage providers and operate the thread. Use HTTPS or localhost for microphone access.
