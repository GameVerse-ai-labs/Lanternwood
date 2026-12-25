# Architecture

Built on the Game Engineering & Operations Blueprint. One container serves the web client and the API; Postgres 16 holds
guest accounts, progress, dawns and feedback.

## Differences from the blueprint

| Blueprint | Here | Why |
|---|---|---|
| Expo / React Native | Vite, TypeScript, Three.js | A detailed 3D world needs direct WebGL control. Native shells can wrap the web build later. |
| Request/response only | WebSocket at `/api/play` | Players share a live world. |
| OAuth sign-in | Guest sessions only | Nothing yet needs a real identity. |
| `vercel.json` | None | The game needs a host that keeps one process running. |

## Live play

- The server owns embers, shrines, lantern light and dawn. Clients send positions, which are speed-checked and bounded.
- Tree collision and water are checked only by the client; a cheater could walk through trees but not teleport.
- Groves live in memory. **Run exactly one instance with one worker.** A restart ends current nights; saved progress survives.
- Growing past one instance means routing each grove code to a fixed instance.

## Behind a proxy

Preserve `Host` and `Origin`, and pass uvicorn `--forwarded-allow-ips` with only the proxy's address, or the
session rate limit will treat all visitors as one.
