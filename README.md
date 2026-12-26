# Lanternwood

A shared night forest for up to 16 players. Gather embers, wake six shrines together and bring back the dawn.
There is no text chat: players talk with five musical notes and gestures.

## Run it

You need [Node 22.18+](https://nodejs.org) and [Python 3.12+](https://www.python.org). Docker is optional.

```
npm run setup
npm run build
npm run dev
```

In Windows PowerShell, if scripts are blocked, type `npm.cmd` instead of `npm`.

Open http://localhost:8000. Set `PORT` to use another port. `npm run dev` starts its own local Postgres 16 in `.data/`.

With Docker instead: `npm run rebuild` (set `APP_PORT` if 8000 is taken).

## Check it

- `npm test` runs the database guard, backend tests, client logic tests and type check.
- `npm run playthrough -- http://localhost:8000` sends two bots through a whole night on a running server.

## Feedback

Players send feedback from **Menu → Give feedback** and see the answers there. To read it:

- `npm run feedback` lists what is waiting on this computer, whether or not the game is running.
- `npm run feedback -- fixed 12 PULL_REQUEST_URL "Your answer"` answers number 12.
- Add `--url https://your-game` for a hosted game, with `FEEDBACK_READ_TOKEN` set.

## Graphics

Choose **Ultra** in the menu on a strong desktop card; Automatic starts at High. The menu shows the frame rate and graphics card in use.

## Where things are

| Folder | Holds |
|---|---|
| `shared/layout.json` | The map, names and colors used by both server and client |
| `backend/app/grove.py` | Game rules; the server decides what happened |
| `backend/app/realtime.py` | WebSocket connections and the shared clock |
| `client/src/world/` | Terrain, trees, water, sky and shrines, all generated in code |
| `tools/` | Build, test and local database scripts |
| `docs/` | Architecture and operations |
