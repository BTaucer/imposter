# Imposter

A party word game for one phone, passed around the table, or [online](#online-play), each
player on their own. Everyone sees the secret word except the imposter. Works on phones, tablets and big screens.

## Run

```sh
cp .env.example .env   # fill in SECRET_KEY and POSTGRES_PASSWORD
docker compose up
```

Open http://localhost:3000. `up` rebuilds what changed, so it is also the command to
run after editing code. Playing needs [Google sign-in](#google-sign-in) set up.

It starts the frontend (Next.js), the backend (Django under gunicorn with uvicorn workers, ASGI), a Redis
for the online rooms' WebSockets and, with `docker-compose.local.yml`, Postgres. Redis needs no setting:
`REDIS_URL` defaults to the compose service.

### Trying it on a phone

Signing in works only on the `APP_URL` address, and Google does not accept an `http`
address with a LAN IP, so `http://<computer's IP>:3000` cannot be used. Instead:

- **Android with a USB cable** (USB debugging on): run `adb reverse tcp:3000 tcp:3000`
  and open `http://localhost:3000` on the phone.
- **Otherwise** use an https tunnel to port 3000, or the deployed site. Set `APP_URL` to
  that address and add `<APP_URL>/api/auth/google/callback` as a redirect URI in Google.

## Google sign-in

Nobody plays without signing in. On one phone only its owner signs in and the other players at
the table are just names; online everybody signs in. Google is the only way to get an account. Create an OAuth
client (type *Web application*) in the
[Google Cloud Console](https://console.cloud.google.com/apis/credentials) with the
redirect URI `<APP_URL>/api/auth/google/callback`, locally
`http://localhost:3000/api/auth/google/callback`. Put its id and secret in `.env`.

The server remembers which words each account has played, so they do not repeat early. An
online round looks at the words of all its players, whoever hosts. A game in progress stays
on the phone if the session ends, and continues after signing in. Losing the network does not
interrupt a round; drawing the next word needs the server.

## Online play

Every player uses their own phone and account. One opens a room, the others open its
invitation link or enter its 4-digit code, and the host lets them in. The server deals the roles, takes the secret votes
and keeps the points; each phone is sent only what its player may see. The flow and the API
are in [docs/online.md](docs/online.md) (in Croatian).

Phones hear about changes over a WebSocket, `/api/rooms/current/socket/` (Django channels,
`apps/rooms/consumers.py`). It carries only `{"type": "changed", "version": N}`; the phone then fetches its own
view over HTTP, so the socket cannot leak a word or a role. Every raise of a room's version
(`room_version_raise`) is sent to the room's group after the transaction commits, through Redis so that every
worker's sockets hear it. A ping every 10 s counts as being there, which keeps the away flags and taking over
from a silent host working. While the socket is down the phone reconnects with a backoff and polls every 3 s.
The socket goes through the same `/api` rewrite of the frontend as everything else: Next.js passes WebSocket
upgrades on, and so does Traefik in production.

Finished rounds are stored as described below; a cancelled one, or one the host skipped, is not. Admins see the rooms,
without words or roles, in the admin under Rooms, and can close one. Room requests are limited per user;
the counts are kept in the database, so all server processes share them.

## Alias

A second game with the same words, for 2 to 6 teams on one phone; choose it on the home screen, which lists
every game (`frontend/lib/games.ts`). One player explains a word to their team without saying it or anything with
the same root. A random team starts, and in each team everyone explains once, in a random order, before anyone
explains again. A guess is +1, a skipped word or one the time ran out on 0. There is no target: teams play as many
circles as they like. Outcomes can be corrected after a turn, and points between turns.

With the setting **Zabranjene riječi** on, every card also shows five forbidden words, and saying one is −1. They
are the word's own **forbidden words**, not its Imposter hints: only words with at least five **Initial** ones are
drawn, and with more than five, a random five are shown.

Cards are drawn in batches (`POST /api/words/cards/` with `forbidden` true or false) and count as played words,
daily limits included, so Imposter and Alias do not repeat each other's words early. The game itself is kept only
on the phone, not on the server. The rules are in `frontend/lib/alias.ts`, the screens in `frontend/components/alias`.
The name shown to players is `ALIAS_NAME` in `frontend/lib/games.ts`.

## Stored games

Every game of every kind is one row of `games.Game`: which game (`imposter`, `guess`, `trio`), who started it
(`host`; online, who hosted it), its complete `settings` and when it ended. The settings of each game, their
defaults and allowed values are in [docs/game-settings.md](docs/game-settings.md) and `docs/game-settings.json`;
the backend's copy is `backend/apps/games/game_settings.json` (the Docker image has only `backend/`), and a test
keeps the two the same.

A game of Uljez also keeps **the player names as typed** and every finished round it is sent or has run online.
A round keeps its word, who the impostors were, every ballot (who voted for whom, who was out), the winner and
everyone's points. The server computes winner and points itself, by the rules in
[docs/scoring.md](docs/scoring.md) (in Croatian), with the points of the game's settings. Pogađaj and Sveta
Trojka store only the game row.

- `GET /api/games/settings/` answers `game-settings.json`, without signing in.
- `POST /api/games/` `{"key", "game": "guess"|"trio", "settings"}` stores the start of a game of Pogađaj or
  Sveta Trojka and answers the complete settings; the same key again answers the stored game.
- `POST /api/games/rounds/` stores a round of Uljez; the first one creates its game with
  `game.settings`. Sending the same round again changes nothing.
- `POST /api/games/<key>/finish/` marks the game as over.

Admins can read and delete games in the admin under Games. Deleting a user deletes
the games they started.

## Roles

Every account has one role: **Basic** (the default), **Premium** or **Admin**. Every
category names the lowest role that may play it:

| Required role | Who plays it | Others see |
|---|---|---|
| Basic | any signed-in user | |
| Premium | premium and admin users | locked (there is no way to buy premium yet) |
| Admin | admins | nothing, it is not listed |

A basic category may have a daily limit, in words a day for each basic user; empty means
no limit. Premium and admin users never have one. A category added by staff requires
Basic until changed. Admins also get the admin at `<APP_URL>/admin`, whose API is [docs/manage-api.md](docs/manage-api.md).

An admin changes roles in the admin under Users, and can also deactivate or delete
accounts, but not demote, deactivate or delete their own. The first admin comes from the
command below. A deactivated account cannot sign in.

## Editing categories and words

`<APP_URL>/admin`: a category's name, icon, required role, daily limit and order, and its words
with their hints; what players thought of them (word feedback) is listed there too. To make the first admin, they sign in to the game once, then:

```sh
docker compose exec imposter-backend python manage.py users_make_admin someone@gmail.com
```

A word can have several hints, and every impostor in a round gets a different one (they
repeat only when there are more impostors than hints). Hints are added and edited on the
word's page, and the admin's Hints page lists all of them. A hint has one of two statuses:

- **Initial**: used in the game.
- **Suggested**: waiting for approval, never shown to players.

To approve suggestions, open Hints, filter by status Suggested, tick them and run the
action **Use in the game** (or change the status of one on the word's page). A word
without an initial hint is not drawn.

Forbidden words for Alias work the same way, on the word's page and under Forbidden words, with the same
statuses and the same action. The starting words (`backend/apps/categories/migrations/seed_general.json`, over
500 in Općenito) each come with five hints and five forbidden words.

A new icon is one line in `backend/apps/categories/models/category.py` and one in
`frontend/lib/category-icons.ts`.

## Production

Runs on Dokploy as a Compose service from `docker-compose.yml`, with a separate Dokploy
Postgres database. `docker-compose.local.yml` is not used there.

1. **Environment**: `APP_URL=https://your-domain` (also turns on secure cookies), new
   `SECRET_KEY`, `DATABASE_URL` (the database's internal connection URL), the Google id and
   secret. No `COMPOSE_FILE`, `POSTGRES_PASSWORD` or `FRONTEND_PORT`.
2. **Domains**: your domain, service `frontend`, port 3000, HTTPS on. That is the only
   public service: it serves the pages and passes `/api/*` to Django, the rooms' WebSocket included.
   The `imposter-redis` service comes with the compose file; nothing to set up.
3. In Google, add `https://your-domain/api/auth/google/callback` as a redirect URI.

## Search engines and AI assistants

The site's name, title and description are in `frontend/lib/site.ts`; the texts of the public
page `/kako-se-igra` are in `frontend/lib/how-to-play.ts`. `/robots.txt`, `/sitemap.xml`,
`/llms.txt` and the structured data are made from them. Their addresses come from `APP_URL`
when the frontend is built, so rebuild it after changing `APP_URL`.

## Code

- `backend/`: Django. `apps/users` (Google sign-in), `apps/categories` (categories,
  words, who may play what), `apps/games` (stored games and scoring; `scoring.py` holds
  the rules), `apps/rooms` (online rooms), `apps/manage` (the admin's API; no models).
  Layers: APIs → services (writes) → selectors (reads) → models.
- `frontend/`: Next.js. `lib/game.ts` holds the rules of the game, `components/screens`
  one file per screen, with its texts written in place (Croatian only).
- Categories and words live in the database. A migration adds the starting ones once;
  after that only the admin changes them.
- `docs/initial-ui.html`: the design this was built from.

## Tests

```sh
cd frontend && pnpm install && pnpm test && pnpm typecheck

docker run -d --rm --name imposter-test-db -p 127.0.0.1:55432:5432 \
  -e POSTGRES_USER=imposter -e POSTGRES_PASSWORD=test postgres:17-alpine
cd backend && SECRET_KEY=test DATABASE_URL=postgresql://imposter:test@localhost:55432/imposter uv run pytest
docker stop imposter-test-db
```
