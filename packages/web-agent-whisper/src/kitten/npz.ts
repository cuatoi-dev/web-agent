import type { KittenVoices } from "./kitten.types.js";

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** Rows of one voice: one row per token count, 256 numbers. */
export const VOICE_ROWS = 510;
export const VOICE_COLS = 256;
const VOICE_BYTES = VOICE_ROWS * VOICE_COLS * 4;

function u16(b: Uint8Array, at: number): number {
  return b[at] | (b[at + 1] << 8);
}

function u32(b: Uint8Array, at: number): number {
  return (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
}

/** One voice of the zip: a `.npy` file with a float32 array of [510, 256]. */
function readNpy(bytes: Uint8Array, name: string): Float32Array {
  const major = bytes[6];
  const headerLen = major === 1 ? u16(bytes, 8) : u32(bytes, 8);
  const start = (major === 1 ? 10 : 12) + headerLen;
  const header = new TextDecoder("latin1").decode(bytes.subarray(major === 1 ? 10 : 12, start)).replace(/\s/g, "");
  if (!header.includes("'<f4'") || !header.includes("(510,256)")) {
    throw new Error(`voices: ${name} is not a float32 array of [510, 256]`);
  }
  if (bytes.length - start !== VOICE_BYTES) {
    throw new Error(`voices: ${name} has ${bytes.length - start} bytes, not ${VOICE_BYTES}`);
  }
  const copy = bytes.slice(start, start + VOICE_BYTES);
  return new Float32Array(copy.buffer, copy.byteOffset, VOICE_COLS * VOICE_ROWS);
}

/**
 * Reads the voices of a `.npz` file: a zip whose `.npy` entries are stored (method 0) or deflated
 * (method 8, through `inflate`). Other entries are skipped.
 */
export async function readVoicesNpz(
  bytes: Uint8Array,
  inflate: (data: Uint8Array) => Promise<Uint8Array>,
): Promise<KittenVoices> {
  let eocd = -1;
  const stop = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= stop; i--) {
    if (u32(bytes, i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("voices_en.npz is not a zip file");
  const count = u16(bytes, eocd + 10);
  let at = u32(bytes, eocd + 16);
  const out: KittenVoices = {};
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || u32(bytes, at) !== CENTRAL) throw new Error("voices_en.npz has a bad zip directory");
    const method = u16(bytes, at + 10);
    const compressed = u32(bytes, at + 20);
    const nameLen = u16(bytes, at + 28);
    const extraLen = u16(bytes, at + 30);
    const commentLen = u16(bytes, at + 32);
    const local = u32(bytes, at + 42);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (!name.endsWith(".npy")) continue;
    if (local + 30 > bytes.length || u32(bytes, local) !== LOCAL) throw new Error("voices_en.npz has a bad zip entry");
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    const raw = bytes.subarray(start, start + compressed);
    if (raw.length !== compressed) throw new Error(`voices_en.npz: ${name} is shorter than its directory says`);
    const data = method === 0 ? raw : method === 8 ? await inflate(raw) : null;
    if (!data) throw new Error(`voices_en.npz: ${name} has compression method ${method}`);
    out[name.slice(0, -4)] = readNpy(data, name);
  }
  if (Object.keys(out).length === 0) throw new Error("voices_en.npz has no .npy voice files");
  return out;
}
