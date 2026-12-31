// Runs in AudioWorkletGlobalScope. Loaded by URL; no imports.
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class WebAgentCaptureProcessor extends AudioWorkletProcessor {
  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (input && input.length > 0) this.port.postMessage(input.slice());
    return true; // the output stays silent: do not copy input to output (no feedback)
  }
}

registerProcessor("web-agent-capture", WebAgentCaptureProcessor);
