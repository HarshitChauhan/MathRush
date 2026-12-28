# MathRush

MathRush is a real-time multiplayer mathematics game. Players join a shared room with a short code, solve the same server-generated question, and earn points based on answer accuracy.

## Requirements

- Node.js 20.19+ (or 22.12+)
- npm

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in two or more browser tabs or devices. The Vite client runs on port 5173 and the Socket.IO server runs on port 3001. To test from another device on your network, open the client using the host machine's LAN address (for example, `http://192.168.1.20:5173`). The client automatically connects to the server at that same hostname. Local-network Vite origins are accepted by default; configure `CLIENT_ORIGIN` explicitly when deploying to production.

## Production build

```sh
npm run build
npm start
```

The build creates the static client in `dist/` and the TypeScript server in `dist-server/`. Host the client static files separately and set `VITE_SERVER_URL` at build time to the public URL of the Socket.IO server. Set `PORT` and comma-separated `CLIENT_ORIGIN` values in the server environment.

## Game rules

- A room supports up to 12 players and needs at least 2 connected players to start.
- The host chooses 5, 10, 15, or 20 rounds; a 5, 10, 15, 20, or 30 second timer; difficulty; and one or more operations.
- The server generates each question, owns the countdown, accepts one answer per player, and calculates all scores. During a round, other players' guesses and the correct answer are not sent to clients. Round results show a synchronized countdown to the next question.
- After the final round, non-host players can return to the same room and wait there while the host decides whether to start another game.
- Points use the accuracy formula `round(max(0, 1 - |guess - answer| / max(|answer|, 1)) * 1000)`. Missing answers score zero.
- The server keeps rooms in memory. Reconnecting players can restore their session; rooms with no connected players are cleaned up after 90 seconds, and finished games expire after 5 minutes.

## Useful commands

```sh
npm run dev       # client and server with hot reload
npm run build     # TypeScript checks and production client build
npm test          # focused game logic tests
```

Sound effects are synthesized in the browser and can be muted from the top bar.
