# Game settings and the universal game record

Every game played, of any kind, is one row of `games.Game`. What it was played with is one JSON column,
`settings`: a complete snapshot, the defaults filled in. The defaults and the allowed values are in
[game-settings.json](game-settings.json); the backend and the frontend both test against that file, as they do
with `scoring-cases.json`.

## Settings of each game

Keys as in `game-settings.json`. An integer setting is in `min`..`max` (and a multiple of `step` when given);
`timer: null` means no time limit; `trio.coins.words` is three integers, the coins of the 1st, 2nd and 3rd word.

- **imposter** (Uljez): `imposters`, `hints`, `timer` (minutes of each discussion, or null), `points`: the points
  of each reason in docs/scoring.md (`hit`, `first`, `allCaught`, `civilOut`, `hidden`, `word`). The rules stay the
  same; only how much each reason is worth changes. With the defaults, scores are exactly as before.
- **guess** (Pogađaj): `seconds` (turn length), `forbidden` (the "Zabranjene riječi" setting), `points` for a
  guessed word, a forbidden word said, and a skipped one.
- **trio** (Sveta Trojka): `seconds`, `betting`, `coins`: `start`, `words`, `bonus` (all three guessed),
  `maxStake` (a bet is at most `min(maxStake, coins the team has)`).

The server takes a partial object, fills in the defaults and refuses a value out of range
(`400 {"message", "extra": {"field": "points.hit"}}`). It answers with the complete object.

## The record: `games.Game`

| Field | |
|---|---|
| `key` | UUID made by the phone, so sending the same game again is harmless |
| `game` | `imposter`, `guess` or `trio` |
| `mode` | `single_phone` or `online` (only Uljez is played online) |
| `host` | the user who started it (online: the room's host); was `owner` |
| `settings` | the snapshot above |
| `created_at`, `finished_at` | |

`hints_on` and `imposter_count` are gone: their values move into `settings` by a data migration (old games get
the other keys at their defaults). Uljez's players, rounds, ballots and points stay in their own tables, linked to
the game. A game of Pogađaj or Sveta Trojka stores nothing but this row: no teams, names or scores.

`Room` likewise has one `settings` column (Uljez settings) in place of `imposter_count` and `hints_on`; a game
started in the room takes a snapshot of it.

## API

- `GET /api/games/settings/` → the content of `game-settings.json` (no sign-in needed).
- `POST /api/games/` `{"key", "game": "guess"|"trio", "settings": {...}}` → `201 {"key", "game", "settings"}`, the
  complete settings. Sent when a game of Pogađaj or Sveta Trojka starts; the same key again answers the stored game
  (`200`). Signed-in users only; throttled like stored rounds.
- `POST /api/games/rounds/` (Uljez on one phone): `game` is `{"key", "players", "settings"}` instead of
  `{"key", "players", "hints_on"}`. The server scores the round with `settings.points` of the game. A round of a game
  whose settings differ from the first round's keeps the game's own.
- `POST /api/games/<key>/finish/`: now for any game of the user.
- Online room settings (`PATCH` of the room's settings): body `{"settings": {...}}` (imposter settings, partial
  allowed) instead of `{"imposters", "hints_on", ...}`; the room view has `settings` instead of those fields. The
  online discussion uses `settings.timer` like the one-phone game.

## Admin API changes (`/api/manage/`)

- `games/` lists every game: filter `game=imposter|guess|trio` as well as `mode`; each result has `game`, `host`
  (was `owner`), `settings`; `players` and `rounds` are empty/0 for Pogađaj and Sveta Trojka.
- `games/<id>/` has `settings`; rounds only for Uljez.
- `stats/`: `games: {"imposter", "guess", "trio"}`, games started in the period by game, and per_day gets
  `games: {"imposter", "guess", "trio"}`.
- `rooms/` results have `settings`.
