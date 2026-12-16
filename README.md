# IcePort

**IcePort** is a self-hosted browser profile manager for Microsoft Edge and Linux NAS. It brings private browser workspaces, per-profile IceCore egress, single-user leases, a NAS web console, and scoped AI management into one project.

- [NAS installation and operation](studio/server/NAS.md)
- [Edge and Windows setup](studio/README.md)
- [HTTP API and AI operations](studio/server/README.md)
- [Management console demo](iceport-demo.html)

## Linux NAS

On a Linux host with Docker Compose v2, install the NAS package and start both services.

```sh
pnpm install --frozen-lockfile
```

Set `ICECORE_DIR` to a compatible IceCore crate, then build and install the NAS package.

```sh
export ICECORE_DIR=/path/to/IceFlow/native/icecore
pnpm ice:nas
cd .output/iceport
sh setup.sh --cloud
```

Clone [IceFlow](https://github.com/HlONGlin/IceFlow), review its license, and point `ICECORE_DIR` to its `native/icecore` directory. IceCore source is maintained separately from this repository. The package builder includes the selected source in the NAS archive so Docker builds the Linux core on the NAS. See the [NAS guide](studio/server/NAS.md) for SSH access, HTTPS reverse proxy, storage, exit nodes, and AI token setup.

The cloud service has a separate Node dependency lockfile. Install it before linting or running the Linux integration test with `npm ci --prefix studio/server/cloud --ignore-scripts`.

## Edge and Windows

Install dependencies, build the IcePort extension, and start the local connector.

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
$env:ICECORE_DIR = 'C:\src\IceFlow\native\icecore'
pnpm ice:build
pnpm ice:native
pnpm ice:start
```

Clone [IceFlow](https://github.com/HlONGlin/IceFlow), review its license, and set `ICECORE_DIR` to its `native/icecore` directory before building the native connector. Load `.output/iceport/chrome-mv3` as an unpacked extension from `edge://extensions/`. The [Edge guide](studio/README.md) covers profile storage, IceCore nodes, and configuration migration.

## AI access

The optional AI API uses a separate `ICEPORT_AI_TOKEN`. Administrators enable AI access for each profile from the management console. The HTTP API, CLI, and MCP interface support structured profile management and lifecycle actions. See the [API reference](studio/server/README.md).

## Development

```sh
pnpm lint
pnpm typecheck
pnpm exec node --test studio/server/test/*.test.mjs studio/tests/nas.test.mjs studio/tests/transport.test.mjs
```

The full desktop tests require a compatible IceCore checkout and a successful `pnpm ice:native` build. The Linux browser integration test uses Docker and that IceCore checkout. The Edge extension build needs Playwright Chromium.

## Project history

IcePort's lightweight Edge isolation layer is based on [SplitSession](https://github.com/Misyuk-T/splitsession), an MIT-licensed project. Its license and source attribution are retained in this repository. IceCore is maintained separately. Obtain it from its project and follow its license before building or redistributing packages that include it.

## License

The SplitSession-derived files are licensed under MIT. Other bundled dependencies and assets retain their respective licenses. IceCore is supplied separately and is not included in this repository.