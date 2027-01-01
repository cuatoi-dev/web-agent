// CLI argument parsing and conflict validation for web-agent-whisper.
import { parseArgs } from "node:util";
import { isLocalSpec, safeFolderName } from "./model-fetch.mjs";
import {
  deriveOwnId, findManifestEntry, isHttpsUrl, isUrlSpec, parseIdList, parseLanguages, validateRuntime,
} from "./model-list.mjs";

export const USAGE = [
  "usage: web-agent-whisper copy-assets <dest> [--stt <list|none>] [--tts <list|none>] [--runtime <name>] [--languages <a,b>] [--whisper <model>] [--whisper-dtype <type>] [--kokoro <model>] [--kokoro-dtype <type>] [--kokoro-voices <list>] [--no-kokoro] [--models <dir>] [--offline]",
  "       web-agent-whisper download-models <dir> [--stt <list|none>] [--tts <list|none>] [--runtime <name>] [--languages <a,b>] [--whisper <model>] [--whisper-dtype <type>] [--kokoro <model>] [--kokoro-dtype <type>] [--kokoro-voices <list>] [--no-kokoro] [--offline]",
  "       web-agent-whisper list-models [--json]",
].join("\n");

function usageError(message) {
  const err = new Error(message);
  err.isUsageError = true;
  return err;
}

const REPO_SPEC_RE = /^[^/@]+\/[^/@]+(?:@.+)?$/;

const RUNTIME_KIND = {
  transformers: "stt",
  tinyasr: "stt",
  kokoro: "tts",
  kitten: "tts",
  pocket: "tts",
};

function assertRuntimeKind(runtime, kind) {
  const allowedKind = RUNTIME_KIND[runtime];
  if (allowedKind !== kind) {
    throw usageError(`runtime "${runtime}" is for --${allowedKind} models, not --${kind}`);
  }
}

function isOwnSpec(spec, manifest) {
  if (findManifestEntry(manifest, spec)) return false;
  return isUrlSpec(spec) || isLocalSpec(spec) || REPO_SPEC_RE.test(spec);
}

/** Parse raw argv into `{ cmd, dest, values }`, or `{ error }` on bad syntax (exit 2). */
export function parseCliArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        stt: { type: "string" },
        tts: { type: "string" },
        runtime: { type: "string" },
        languages: { type: "string" },
        whisper: { type: "string" },
        "whisper-dtype": { type: "string" },
        kokoro: { type: "string" },
        "kokoro-dtype": { type: "string" },
        "kokoro-voices": { type: "string" },
        "no-kokoro": { type: "boolean" },
        models: { type: "string" },
        offline: { type: "boolean" },
        json: { type: "boolean" },
      },
    });
  } catch {
    return { error: USAGE };
  }
  const { positionals, values } = parsed;
  const [cmd, dest] = positionals;
  if (cmd === "list-models") {
    if (positionals.length > 1) return { error: USAGE };
    return { cmd, dest: null, values };
  }
  if ((cmd !== "copy-assets" && cmd !== "download-models") || !dest || positionals.length > 2) {
    return { error: USAGE };
  }
  if (cmd === "download-models" && values.models !== undefined) {
    return { error: `download-models does not accept --models\n${USAGE}` };
  }
  const hasKokoroFlag = values.kokoro !== undefined
    || values["kokoro-dtype"] !== undefined
    || values["kokoro-voices"] !== undefined;
  if (values["no-kokoro"] === true && hasKokoroFlag) {
    return { error: `--no-kokoro cannot be used with --kokoro, --kokoro-dtype or --kokoro-voices\n${USAGE}` };
  }
  if (values.kokoro !== undefined && values.kokoro.length === 0) {
    return { error: `--kokoro requires a value\n${USAGE}` };
  }
  if (values.whisper !== undefined && values.stt !== undefined) {
    return { error: `--whisper cannot be used with --stt\n${USAGE}` };
  }
  if ((values.kokoro !== undefined || values["no-kokoro"] === true) && values.tts !== undefined) {
    return { error: `--kokoro/--no-kokoro cannot be used with --tts\n${USAGE}` };
  }
  return { cmd, dest, values };
}

/** True when a voice model is copied by default: WEB_AGENT_KOKORO=0 turns the default voice off. */
function defaultVoiceEnabled(env) {
  return env.WEB_AGENT_KOKORO !== "0";
}

/** True when the host asked for Kokoro itself with a --kokoro... option or WEB_AGENT_KOKORO_MODEL. */
function kokoroAsked(options, env) {
  return options.kokoro !== undefined || options.kokoroDtype !== undefined || options.kokoroVoices !== undefined
    || env.WEB_AGENT_KOKORO_MODEL !== undefined;
}

function classifySpecs(rawList, kind, manifest, opts) {
  let ownCount = 0;
  const items = [];
  for (const spec of rawList) {
    const manifestEntry = findManifestEntry(manifest, spec);
    if (manifestEntry) {
      if (manifestEntry.kind !== kind) {
        throw usageError(`model "${spec}" is a ${manifestEntry.kind} model, not ${kind}`);
      }
      items.push({ type: "manifest", spec, entry: manifestEntry, runtime: manifestEntry.runtime, id: manifestEntry.id, kind });
      continue;
    }
    if (isUrlSpec(spec)) {
      if (!isHttpsUrl(spec)) {
        throw usageError(`only https:// links are supported: ${spec}`);
      }
      if (ownCount > 0) throw usageError(`only one own ${kind} model is allowed per run`);
      ownCount += 1;
      const runtime = validateRuntime(opts.runtime);
      assertRuntimeKind(runtime, kind);
      const languages = parseLanguages(opts.languages);
      items.push({ type: "own", spec, runtime, languages, id: deriveOwnId(spec), kind });
      continue;
    }
    if (isLocalSpec(spec)) {
      if (ownCount > 0) throw usageError(`only one own ${kind} model is allowed per run`);
      ownCount += 1;
      const runtime = validateRuntime(opts.runtime);
      assertRuntimeKind(runtime, kind);
      const languages = parseLanguages(opts.languages);
      items.push({ type: "own", spec, runtime, languages, id: deriveOwnId(spec), kind });
      continue;
    }
    if (REPO_SPEC_RE.test(spec)) {
      if (ownCount > 0) throw usageError(`only one own ${kind} model is allowed per run`);
      ownCount += 1;
      const runtime = validateRuntime(opts.runtime);
      assertRuntimeKind(runtime, kind);
      if (runtime !== "transformers" && runtime !== "kokoro") {
        throw usageError(`a repository spec is supported for transformers and kokoro only; runtime "${runtime}" needs a local file, folder, or https:// link`);
      }
      const languages = parseLanguages(opts.languages);
      items.push({ type: "repo", spec, runtime, languages, id: safeFolderName(spec), kind });
      continue;
    }
    throw usageError(`unknown ${kind} model "${spec}". Run "web-agent-whisper list-models" to see available ids.`);
  }
  return { items, ownCount };
}

/** Build validated `{ sttItems, ttsItems }` with conflict, own-model, duplicate-id, and empty-selection checks. */
export function buildSelection(options, manifest, env) {
  const defaultStt = manifest.defaultStt ?? manifest.defaultWhisper;
  const defaultTts = manifest.defaultTts ?? manifest.defaultKokoro;

  if (options.whisper !== undefined && options.stt !== undefined) {
    throw usageError("--whisper cannot be used with --stt");
  }
  if ((options.kokoro !== undefined || options.noKokoro === true) && options.tts !== undefined) {
    throw usageError("--kokoro/--no-kokoro cannot be used with --tts");
  }

  let sttList;
  if (options.stt !== undefined) {
    sttList = parseIdList(options.stt, "stt");
  } else {
    const w = options.whisper ?? env.WEB_AGENT_WHISPER_MODEL ?? defaultStt;
    sttList = w ? [w] : [];
  }

  let ttsList;
  let kokoroByFlag = false;
  if (options.tts !== undefined) {
    ttsList = parseIdList(options.tts, "tts");
  } else if (kokoroAsked(options, env)) {
    const k = options.kokoro ?? env.WEB_AGENT_KOKORO_MODEL ?? manifest.defaultKokoro ?? "kokoro-v1.0";
    ttsList = k ? [k] : [];
    kokoroByFlag = true; // the legacy Kokoro flags name a Kokoro model
  } else if (defaultVoiceEnabled(env)) {
    ttsList = defaultTts ? [defaultTts] : [];
  } else {
    ttsList = [];
  }

  if (sttList.length === 0 && ttsList.length === 0) {
    throw usageError("nothing to copy: choose at least one --stt or --tts model");
  }

  const sttWillClassify = options.stt !== undefined || sttList.length !== 1;
  const ttsWillClassify = options.tts !== undefined || ttsList.length !== 1;
  const sttOwnCount = sttWillClassify ? sttList.filter((s) => isOwnSpec(s, manifest)).length : 0;
  const ttsOwnCount = ttsWillClassify ? ttsList.filter((s) => isOwnSpec(s, manifest)).length : 0;
  if (sttOwnCount > 0 && ttsOwnCount > 0) {
    throw usageError("only one own model is allowed per run: pass it with --stt or --tts, not both");
  }

  const useLegacyStt = options.stt === undefined && sttList.length === 1;
  // A default voice model without a manifest entry (an older manifest) is the legacy Kokoro model.
  const useLegacyTts = kokoroByFlag
    || (options.tts === undefined && ttsList.length === 1
      && !findManifestEntry(manifest, ttsList[0]) && Boolean(manifest.kokoro?.[ttsList[0]]));

  const sttRes = useLegacyStt
    ? {
      items: [{
        type: "legacy-whisper",
        spec: sttList[0],
        runtime: "transformers",
        id: sttList[0],
        kind: "stt",
        languages: options.languages !== undefined ? parseLanguages(options.languages) : null,
      }],
      ownCount: 0,
    }
    : classifySpecs(sttList, "stt", manifest, options);

  const ttsRes = useLegacyTts
    ? {
      items: [{
        type: "legacy-kokoro",
        spec: ttsList[0],
        runtime: "kokoro",
        id: ttsList[0],
        kind: "tts",
        languages: options.languages !== undefined ? parseLanguages(options.languages) : null,
      }],
      ownCount: 0,
    }
    : classifySpecs(ttsList, "tts", manifest, options);

  const totalOwn = sttRes.ownCount + ttsRes.ownCount;
  const hasLegacyFlag = options.whisper !== undefined || options.kokoro !== undefined;

  if (options.runtime !== undefined && totalOwn === 0) {
    throw usageError(
      hasLegacyFlag
        ? "--runtime cannot be used with --whisper or --kokoro"
        : "--runtime can only be used with an own model passed via --stt or --tts",
    );
  }
  if (options.languages !== undefined && totalOwn === 0 && !hasLegacyFlag) {
    throw usageError("--languages can only be used with an own model, --whisper, or --kokoro");
  }

  if (options.tts !== undefined && (options.kokoroDtype !== undefined || options.kokoroVoices !== undefined)) {
    const hasKokoro = ttsRes.items.some((i) => i.runtime === "kokoro");
    if (!hasKokoro) {
      throw usageError("--kokoro-dtype and --kokoro-voices require a Kokoro model in --tts");
    }
  }

  const seen = new Set();
  for (const item of [...sttRes.items, ...ttsRes.items]) {
    if (seen.has(item.id)) {
      throw usageError(`duplicate model id "${item.id}"`);
    }
    seen.add(item.id);
  }
  return { sttItems: sttRes.items, ttsItems: ttsRes.items };
}
