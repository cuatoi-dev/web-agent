# @cuatoi/web-agent-whisper-models

This package carries the Whisper speech model files that web-agent voice
dictation uses. It ships a committed `manifest.json` and a manual tool,
`bin/prepare.mjs`. The model files are not stored in git. They are listed in the
manifest with a size and a sha256 hash, and the tool fills `assets/models/`. The
published npm tarball includes the files.

The package has no dependencies. Nothing runs at install time.

## Download the model files (online)

Run the tool from the package folder:

```bash
node bin/prepare.mjs
```

The tool downloads every file in the manifest, checks its size and sha256 hash,
and writes it under `assets/models/`. To get one model only, add
`--model <id>`, for example `--model whisper-tiny.en`.

## Import model files (offline)

If the machine has no network, copy the model files from another machine, then
run:

```bash
node bin/prepare.mjs --from <dir>
```

The folder `<dir>` must keep the layout in `manifest.json`. For example,
`<dir>/whisper-tiny.en/config.json`. The tool copies each file and checks its
size and sha256 hash. It makes no network request in this mode.

## Verify existing files

```bash
node bin/prepare.mjs --check
```

The command writes nothing. It exits with code 0 when every file exists and
matches the manifest. Otherwise it prints the first problem and exits with
code 1.

## Publish manually

Automated releases exclude this package. A maintainer publishes it by hand when
the model changes:

1. Run `node bin/prepare.mjs` so `assets/models/` is complete.
2. Raise `version` in `package.json`.
3. Run `pnpm --filter @cuatoi/web-agent-whisper-models publish` from the
   workspace root.

The `prepublishOnly` script checks that you use pnpm and runs
`node bin/prepare.mjs --check`. The publish stops if a model file is missing or
does not match the manifest.

## License

Apache-2.0. See `NOTICE` for the licenses of the model files.
