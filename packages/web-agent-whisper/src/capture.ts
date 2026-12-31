import type {
  CaptureDeps, CaptureGraph, MicrophoneCapture, MicrophoneError, MicrophoneErrorCode,
} from "./types.js";

/** No sample for this long, near the start, means the audio graph is stuck. */
const STALL_MS = 1000;
/** The guard watches only the start of a capture. */
const WATCH_MS = 3000;

function micError(e: unknown): MicrophoneError {
  const name = e instanceof Error ? e.name : "";
  const code: MicrophoneErrorCode =
    name === "NotFoundError" || name === "OverconstrainedError" ? "no-mic" : "mic-blocked";
  const message = e instanceof Error ? e.message : String(e);
  return Object.assign(new Error(message), { code });
}

function defaultDeps(): CaptureDeps {
  return {
    getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
    // No output device: the context then runs on its own clock. With the default output device
    // Chrome sometimes starts that clock about 2 s late, and the microphone samples in between are
    // lost. A browser that does not know `sinkId: { type: "none" }` ignores it; the stall guard in
    // `startCapture` covers that case.
    createAudioContext: () => new AudioContext({ sinkId: { type: "none" } } as AudioContextOptions),
    createWorkletNode: (ctx, name) => new AudioWorkletNode(ctx, name),
    workletUrl: () => new URL("./capture-worklet.js", import.meta.url).href,
  };
}

/**
 * Starts the always-on microphone. Throws a MicrophoneError ("mic-blocked" or "no-mic").
 * If no sample arrives for 1 s near the start, the audio context is replaced once by a new one
 * that reads the same stream.
 */
export async function startCapture(overrides: Partial<CaptureDeps> = {}): Promise<MicrophoneCapture> {
  const deps: CaptureDeps = { ...defaultDeps(), ...overrides };
  let stream: MediaStream;
  try {
    // Echo cancellation is off: live mode expects headphones, and the filter could also cut the
    // speaker's own words while the agent talks.
    stream = await deps.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    throw micError(e);
  }
  const tracks = stream.getAudioTracks();
  const sampleListeners = new Set<(samples: Float32Array) => void>();
  const errorListeners = new Set<(code: MicrophoneErrorCode) => void>();
  const onEnded = (): void => {
    for (const l of errorListeners) l("no-mic");
  };
  const watchUntil = Date.now() + WATCH_MS;
  let graph: CaptureGraph | null = null;
  let rate = 0;
  let rebuilt = false;
  let rebuilding: Promise<void> | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function disarm(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function arm(): void {
    disarm();
    if (stopped || Date.now() >= watchUntil) return;
    timer = setTimeout(onStall, STALL_MS);
  }

  async function build(): Promise<CaptureGraph> {
    const ctx = deps.createAudioContext();
    try {
      await ctx.audioWorklet.addModule(deps.workletUrl());
      const node = deps.createWorkletNode(ctx, "web-agent-capture");
      const source = ctx.createMediaStreamSource(stream);
      source.connect(node);
      node.connect(ctx.destination); // the worklet writes silence; the link keeps `process` running
      node.port.onmessage = (e: MessageEvent<Float32Array>) => {
        arm();
        for (const l of sampleListeners) l(e.data);
      };
      rate = ctx.sampleRate;
      const built = { ctx, node, source };
      graph = built;
      if (ctx.state === "suspended") await ctx.resume();
      return built;
    } catch (e) {
      graph = null;
      await ctx.close().catch(() => undefined);
      throw e;
    }
  }

  async function teardown(g: CaptureGraph): Promise<void> {
    g.node.port.onmessage = null;
    g.source.disconnect();
    g.node.disconnect();
    await g.ctx.close();
  }

  function onStall(): void {
    timer = null;
    if (stopped || rebuilt || !graph) return;
    rebuilt = true;
    const old = graph;
    rebuilding = (async () => {
      try {
        graph = null;
        await teardown(old).catch(() => undefined);
        if (stopped) return;
        await build();
        if (stopped && graph) await teardown(graph).catch(() => undefined);
      } catch {
        for (const l of errorListeners) l("no-mic");
      }
    })();
  }

  async function stop(): Promise<void> {
    if (stopped) return;
    stopped = true;
    disarm();
    for (const t of tracks) t.removeEventListener("ended", onEnded);
    for (const t of stream.getTracks()) t.stop();
    sampleListeners.clear();
    errorListeners.clear();
    await rebuilding?.catch(() => undefined);
    const g = graph;
    graph = null;
    if (g) await teardown(g);
  }

  try {
    await build();
    for (const t of tracks) t.addEventListener("ended", onEnded);
    arm();
  } catch (e) {
    await stop().catch(() => undefined);
    throw e;
  }
  return {
    get sampleRate() {
      return rate;
    },
    onSamples(listener) {
      sampleListeners.add(listener);
      return () => sampleListeners.delete(listener);
    },
    onError(listener) {
      errorListeners.add(listener);
      return () => errorListeners.delete(listener);
    },
    stop,
  };
}
