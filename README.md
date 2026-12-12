# Molly's Christmas Music Extravaganza

A local-network, professional-style Christmas music quiz for three phone players, an audience display, and a quizmaster. Built with React, TypeScript, Vite, Tailwind CSS, Framer Motion, Express, Socket.IO, and the Spotify Web API.

## Routes

- `/quizmaster` — quizmaster console
- `/display` — TV or projector audience display
- `/player` — mobile phone controller; also generate this route from the displayed QR code

## Requirements

- Node.js 20+
- Spotify Premium for every playback-enabled quizmaster account
- Spotify Developer app
- Devices on the same Wi-Fi/Ethernet network

## Local setup

1. Install dependencies:

   ```powershell
   npm install
   ```

2. Copy `.env.example` to `.env`.

3. Create a Spotify application at the Spotify Developer Dashboard and add this redirect URI:

   ```text
   http://localhost:3001/api/spotify/callback
   ```

   For a LAN deployment, add the actual host address instead, for example:

   ```text
   http://192.168.1.50:3001/api/spotify/callback
   ```

4. Put the Client ID, Client Secret, and matching redirect URI in `.env`. Leave `PUBLIC_BASE_URL` blank to detect the LAN address automatically, or set it to a fixed LAN/reverse-proxy URL.

### Windows firewall for LAN phones

Allow Node.js and the Vite development server through Windows Defender Firewall on the private network:

```powershell
New-NetFirewallRule -DisplayName "Molly Quiz Vite" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "Molly Quiz Express" -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private
```

Run those commands as Administrator. Confirm the Windows network is set to **Private**, allow inbound TCP on ports 5173 and 3001, and ensure router guest/device isolation is disabled.

The quizmaster and players must use the LAN URL shown in the quizmaster's **JOIN QR** panel. Do not scan a `localhost` or `127.0.0.1` URL from a phone.

5. Start the app:

   ```powershell
   npm run dev
   ```

6. Open:

   - `http://localhost:5173/quizmaster`
   - `http://localhost:5173/display`
   - `http://<LAN-IP>:5173/player`

## Home-network production deployment

```powershell
npm install
npm run build
npm start
```

Set `NODE_ENV=production` automatically through the start script and open `http://<LAN-IP>:3001`. The Express server serves the built frontend and Socket.IO from the same origin.

For permanent LAN hosting, reserve a DHCP IP address for the PC and run `npm start` as a scheduled task or on startup.

## Spotify setup

The quizmaster uses Spotify OAuth to retrieve playlists and track metadata. Playback control is intended for the Quizmaster's authenticated Premium Spotify account through the Web Playback SDK. The server only exposes answer metadata after the reveal action. Do not expose the quizmaster route publicly.

## Quizmaster controls

| Key | Action |
|---|---|
| Space | Pause timer |
| N | Next question |
| R | Reveal answer |
| B | Reset buzzers |
| 1–3 | Award the first-buzz player +1/+2/+3 points |
| ESC | Emergency stop |

## Buzzer architecture

- Phones emit `player:buzz` with `sentAt = Date.now()`.
- The server checks round state, a single winner, and a player-specific lock.
- The server stores the first winner and compares millisecond timestamps from the arrival path.
- Late buzzes are ignored.
- Duplicate socket buzzes are prevented by both server lock and winner state.
- Player reconnect identity is stored in `localStorage` and reused through `player:join`.

## Socket event architecture

| Event | Direction | Purpose |
|---|---|---|
| `player:join` | Player → server | Join or reconnect |
| `player:assigned` | server → player | Assign name, colour and reconnect ID |
| `player:buzz` | Player → server | Submit timestamped buzz |
| `buzz:winner` | server → all | Broadcast winning player |
| `quizmaster:action` | Quizmaster → server | Start rounds, reveal, score and timer actions |
| `game:state` | server → all | Authoritative game snapshot |

## State persistence

Small local deployments use `game-state.json` for persistent scores and reconnect-safe game state. A larger hosted deployment should replace this file with PostgreSQL and session-backed authentication.

## Suggested database schema for hosted deployment

```sql
CREATE TABLE games (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL,
  round_index INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE players (
  id UUID PRIMARY KEY,
  game_id UUID NOT NULL REFERENCES games(id),
  name TEXT NOT NULL,
  colour TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  round_score INTEGER NOT NULL DEFAULT 0,
  buzzes INTEGER NOT NULL DEFAULT 0,
  correct_answers INTEGER NOT NULL DEFAULT 0,
  answer_attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE buzz_events (
  id BIGSERIAL PRIMARY KEY,
  game_id UUID NOT NULL REFERENCES games(id),
  player_id UUID NOT NULL REFERENCES players(id),
  sent_at_ms BIGINT NOT NULL,
  received_at_ms BIGINT NOT NULL,
  won BOOLEAN NOT NULL DEFAULT false
);
```

## Security notes

- Keep Spotify secrets on the server only.
- HTTPS is recommended for public hosting and Spotify generally requires it for production redirects.
- Run an auth gate around `/quizmaster` before internet exposure.
- Restrict Socket.IO quizmaster actions with role authentication for any hosted deployment.

## MVP mode: Spotify Coming Soon

Spotify authentication and playback are not required for the MVP. The game can run all rounds, scoring, timers, audience display, and buzzer features without Spotify credentials. Spotify services remain in the codebase and are hidden/disabled in the UI until re-enabled.
