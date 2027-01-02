# Admin API (`/api/manage/`)

The API of the custom admin at `<APP_URL>/admin`. It replaces the Django admin, which is removed.

- Every endpoint needs a signed-in user with the role **admin**; anyone else gets `403`.
- JSON in and out. Errors are `400 {"message": "...", "extra": {...}}`, like the rest of the API, in Croatian.
- Paginated lists take `?page=1&page_size=50` (max 200) and answer `{"count": n, "results": [...]}`. Lists without pagination say so.
- Times are ISO 8601 with a time zone; dates are `YYYY-MM-DD` in the server's time zone.
- Games are named by id: `imposter` (shown as Uljez), `guess` (Pogađaj), `trio` (Sveta Trojka).
- Never sent: a room's `live` field (the word and the roles), session keys.
- Creating answers `201`, deleting `204` (also when it was already gone). An unknown id in the path is a `404`.

## Meta

`GET meta/` → `{"icons": [{"value", "label"}], "roles": [{"value", "label"}], "games": [{"id", "name"}], "methods": [{"value", "label"}]}`

Methods of a Sveta Trojka word: `explain` (Objasni), `draw` (Nacrtaj), `act` (Pokaži).

## Statistics

`GET stats/?days=30` (1–365) → totals, and counts over the last `days` days ("period"):

```json
{
  "users": {"total": 0, "active": 0, "new": 0, "by_role": {"basic": 0, "premium": 0, "admin": 0}, "signed_in": 0},
  "words": {"categories": 0, "words": 0, "active": 0,
            "hints": {"initial": 0, "suggested": 0}, "forbidden": {"initial": 0, "suggested": 0},
            "without_hint": 0, "without_forbidden": 0,
            "trio_cards": {"total": 0, "active": 0}},
  "draws": {"total": 0, "period": 0, "by_game": {"imposter": 0, "guess": 0, "trio": 0}},
  "games": {"imposter": 0, "guess": 0, "trio": 0},
  "imposter": {"games": 0, "rounds": 0, "online_rounds": 0, "civilian_wins": 0, "imposter_wins": 0},
  "rooms": {"open": 0, "playing": 0, "members": 0},
  "feedback": {"up": 0, "down": 0},
  "per_day": [{"date": "2027-01-01", "draws": {"imposter": 0, "guess": 0, "trio": 0},
               "games": {"imposter": 0, "guess": 0, "trio": 0},
               "rounds": 0, "new_users": 0, "active_users": 0}],
  "top_words": [{"id": 0, "text": "", "category": "", "draws": 0}],
  "worst_words": [{"id": 0, "text": "", "category": "", "up": 0, "down": 0}]
}
```

- A draw is one word drawn by its player: an online round counts once (its host's), a Sveta Trojka card three times. This holds for `draws`, `per_day.draws`, `top_words` and the `draws` of words and users.
- `users.active` and `per_day.active_users`: users who got a word in the period, online players included. `users.new`: accounts created in it. `users.signed_in`: users with an unexpired session.
- `words.without_hint` / `without_forbidden`: active words that Uljez / Pogađaj with forbidden words cannot use (no Initial hint / fewer than 5 Initial forbidden words).
- `games` and `per_day.games`: games started in the period, by game (a game of Pogađaj or Sveta Trojka is stored when it starts, one of Uljez with its first round). `imposter.games` is the same as `games.imposter`.
- `draws.period` and `by_game`, `games`, `imposter.*` and `feedback` are over the period; `rooms` is now: `open` and `playing` are as in the room list (a playing room is not counted as open), `members` are those accepted in open rooms. `trio_cards.active` counts cards marked active.
- `per_day` has one entry for every day of the period, oldest first. `top_words`: 10 most drawn in the period. `worst_words`: 10 with the most `down` ratings in the period.

## Categories (not paginated)

- `GET categories/` → `[{"id", "name", "icon", "required_role", "daily_limit", "position", "active", "word_count", "active_word_count"}]`, ordered by position.
- `POST categories/` `{"name", "icon", "required_role", "daily_limit", "active"}` → the category, placed last.
- `PATCH categories/<id>/` any of those fields → the category.
- `DELETE categories/<id>/` → `204`. Deletes its words.
- `POST categories/order/` `{"ids": [..all ids in the new order..]}` → `204`.

## Words

- `GET words/?category=&q=&active=true|false&missing=hint|forbidden&suggested=hint|forbidden&page=`
  → results `[{"id", "text", "active", "category": {"id", "name"}, "hints": {"initial", "suggested"}, "forbidden": {"initial", "suggested"}, "draws"}]`, ordered by text.
  `q` searches the word, its hints and forbidden words. `missing=hint`: no Initial hint; `missing=forbidden`: fewer than 5 Initial forbidden words. `suggested=…`: has suggested ones waiting.
- `POST words/` `{"category", "text", "active"}` → the word (detail shape).
- `POST words/bulk/` `{"category", "texts": ["..."]}` → `{"created": n, "skipped": ["..."]}` (skipped: already in the category in any letter case, or empty; as sent, trimmed). New words are active and have no hints yet.
- `GET words/<id>/` → `{"id", "text", "active", "category": {"id", "name"}, "hints": [{"id", "text", "status", "created_at"}], "forbidden": [same], "draws", "feedback": {"up", "down"}}`.
- `PATCH words/<id>/` `{"text"?, "category"?, "active"?}` → detail. `DELETE words/<id>/` → `204`.

## Hints (Uljez) and forbidden words (Pogađaj)

Both have the same endpoints; below for hints, the same under `forbidden/` and `words/<id>/forbidden/`. `status` is `initial` (used in the game) or `suggested` (waiting).

- `POST words/<id>/hints/` `{"text", "status"?}` (default `initial`) → `{"id", "text", "status", "created_at"}`. A duplicate in the word (case-insensitive) is a `400`.
- `PATCH hints/<id>/` `{"text"?, "status"?}` → the hint. `DELETE hints/<id>/` → `204`.
- `GET hints/?status=&category=&q=&page=` → results `[{"id", "text", "status", "created_at", "word": {"id", "text"}, "category": {"id", "name"}}]`, newest first.
- `POST hints/use/` `{"ids": [...]}` → `{"updated": n}`: sets them to `initial`.

## Sveta Trojka cards

A card is three of the words, each with its method, in a fixed order: the first is worth 1 coin, the second 2,
the third 3, so they go from easiest to hardest. A card belongs to a category, and its words are of that category.
It is drawn only while it and all its words are active.

- `GET trio-cards/?category=&q=&active=true|false&page=` → results `[{"id", "active", "category": {"id", "name"}, "words": [{"id", "text", "method"}], "draws"}]`, newest first; `words` in order (`id` is the word's). `q` searches the words. `draws`: times the card was drawn.
- `POST trio-cards/` `{"category", "active"?, "words": [{"word": id, "method"}, x3]}` → the card. Three different words of the category (`400` otherwise).
- `GET trio-cards/<id>/` → the card. `PATCH trio-cards/<id>/` any of `category`, `active`, `words` → the card. `DELETE trio-cards/<id>/` → `204`.

## Word feedback (Uljez)

- `GET feedback/?rating=up|down&category=&q=&page=` → results `[{"id", "created_at", "rating", "comment", "word": {"id", "text"} | null, "category": {"id", "name"} | null, "user": {"id", "email", "name"} | null}]`, newest first.
- `DELETE feedback/<id>/` → `204`.

## Users

- `GET users/?role=&active=true|false&q=&page=` → results `[{"id", "email", "name", "avatar_url", "role", "is_active", "last_login", "created_at", "sessions", "draws"}]`, newest first. `q` searches e-mail and name; `sessions` counts unexpired ones.
- `GET users/<id>/` → the same plus `{"games": n, "draws_by_game": {"imposter", "guess", "trio"}}`. `games`: the stored games they started (`host`), which go when they are deleted.
- `PATCH users/<id>/` `{"role"?, "is_active"?}` → the user. Deactivating ends their sessions. An admin cannot demote or deactivate themself (`400`).
- `DELETE users/<id>/` → `204`; not oneself (`400`). Deletes the games they entered.
- `POST users/<id>/sign-out/` → `{"ended": n}`: ends all their sessions.

## Sessions

- `GET sessions/?user=&page=` → results `[{"id", "user": {"id", "email", "name"}, "last_activity", "expires_at", "current"}]`, most recently active first; only unexpired sessions of existing users. `id` is an opaque hash of the key, never the key. `current`: the session of this request.
- `DELETE sessions/<id>/` → `204`: signs that session out (`404` if there is none). Ending one's own session, here or with `users/<id>/sign-out/`, signs this request out too.

## Online rooms (Uljez)

- `GET rooms/?status=open|playing|closed&q=&page=` → results `[{"id", "code", "status", "host": {"id", "email", "name"} | null, "settings", "members": [{"name", "status", "away"}], "rounds", "created_at", "changed_at", "closed_at"}]`, newest first. `settings`: the room's Uljez settings for the next round, complete (see [game-settings.md](game-settings.md)). `status`: `closed`, `playing` (open with a round in `live`), or `open`. `q` searches the code and the host's e-mail. `rounds`: finished rounds of its games.
- `POST rooms/<id>/close/` → the room: closes an open room the way an idle room is closed. A closed one is a `400`.

## Stored games

Every game of every kind, see [game-settings.md](game-settings.md).

- `GET games/?game=imposter|guess|trio&mode=single_phone|online&q=&page=` → results `[{"id", "created_at", "finished_at", "game", "mode", "settings", "host": {"id", "email", "name"}, "players": ["..."], "rounds"}]`, newest first. `settings`: the game's complete settings, as it was started. `players` is `[]` and `rounds` `0` for Pogađaj and Sveta Trojka, which store no players or rounds. `q` searches the host's e-mail and the player names.
- `GET games/<id>/` → the same plus `"totals": [{"name", "points"}]` (best first) and `"rounds": [{"number", "word": "...", "winner": "civilians|imposters", "word_guessed", "imposters": ["..."], "points": [{"name", "points"}], "ballots": [{"number", "votes": [{"voter", "for", "also": []}], "out": "..."}]}]` (both empty for Pogađaj and Sveta Trojka).
- `DELETE games/<id>/` → `204`.
- A vote has one target, so `also` is always empty; it is kept for the format.

## Changes elsewhere

- `WordDraw` gets `game` (`imposter` | `guess` | `trio`, default `imposter`) so draws can be counted per game. `POST /api/words/cards/` is Pogađaj only and records `guess` (no `game` field).
- `POST /api/trio/cards/` `{"categories": [ids], "count": 1..10}` → `[{"id", "category", "words": [{"id", "text", "method"}]}]` (words in order): active cards of the chosen open categories, those whose words the user drew least first, random among equals. Every word of a card is recorded as a `trio` draw and counts against daily limits, so a card needs three words left in its category's limit. None left: `400 {"message": "Odabrane kategorije nemaju kartica za Svetu Trojku. Odaberi drugu."}`.
- The sign-in link `/api/auth/google/?next=admin` now ends at `<APP_URL>/admin` instead of `/api/admin/`.
