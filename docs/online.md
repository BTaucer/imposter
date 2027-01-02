# Online sobe

Svaki igrač je na svom mobitelu i prijavljen svojim Google računom. Razgovara se uživo ili preko poziva;
igra vodi uloge, glasanje i bodove. Pravila i bodovi su isti kao na jednom mobitelu, vidi [scoring.md](scoring.md).

## Tijek

1. **Ulaz.** "Online" otvara ekran s poljem za 4-znamenkasti kod i gumbom "Nova soba". Tko stvori sobu, domaćin je.
   "Pošalji link" otvara dijeljenje (WhatsApp i slično; gdje ga nema, WhatsApp), a ikona lijevo samo kopira link
   `/?room=<kod>`. Tko ga otvori, prijavi se ako treba i zahtjev se šalje sam, pod zadnjim imenom ili imenom s računa.
2. **Zahtjev.** Tko upiše kod ili otvori link, čeka. Domaćin ga prihvati ili odbije. Do tada vidi samo ime domaćina.
3. **Čekaonica.** Domaćin bira postavke Uljeza (broj uljeza, hint, vrijeme rasprave, bodove; vidi
   [game-settings.md](game-settings.md)) i kategorije (prema svojoj ulozi i dnevnom limitu) i pokreće igru.
   Treba 3 do 12 igrača. Riječ se bira među onima koje su igrači runde zajedno dobili najmanje puta, pa se ne
   ponavlja ni kad se domaćin promijeni. Dnevni limit troši samo domaćin.
4. **Uloge.** Svatko vidi samo svoju. Kad svi potvrde, počinje rasprava. Domaćin može nastaviti i bez čekanja.
5. **Rasprava**, dok domaćin ne pokrene glasanje. Svoju ulogu igrač može ponovno pogledati. S postavljenim
   vremenom (`timer`, u minutama) svaka rasprava ima cijelo vrijeme, kao na jednom mobitelu: `discussion_ms`
   kreće od 0 nakon svakog glasanja. Bez vremena se zbraja cijela runda, kao i prije.
6. **Tajno glasanje.** Vidi se tko je glasao, ne i za koga. Kod izjednačenja odlučuje slučaj, jer bi
   domaćin mogao biti uljez. Izbačeni prate igru, ali ne glasaju.
7. **Ishod glasanja**, pa opet rasprava ili kraj runde. Jedini uljez, kad je uhvaćen, naglas pogađa riječ, a
   presudu upiše domaćin; ako je on uljez, prvi drugi igrač po redu.
8. **Rezultati**, ocjena riječi (svatko svoju), pa sljedeća runda ili kraj igre i povratak u čekaonicu.

**Preskakanje.** Domaćin može preskočiti rundu, npr. zbog loše riječi: dok se gledaju uloge, u raspravi ili nakon
ishoda glasanja, ali ne dok glasanje traje. Svi tada vide riječ i uljeze, nitko ne dobiva bodove, runda se ne sprema
i ne broji, a riječ može ocijeniti samo domaćin. Slijedi sljedeća runda ili kraj igre.

**Postavke i igra.** Igra pri početku uzima kopiju postavki sobe i sve njezine runde boduju se njome. Ako domaćin
između rundi promijeni postavke tako da se razlikuju od kopije igre, igra završava (kao "Kraj igre") i vraća se u
čekaonicu; sljedeća runda počinje novu igru s novim postavkama. Iste postavke ili samo druge kategorije igru ne
prekidaju. Dok runda traje, promjena se ne prihvaća (ne radi ništa).

**Izlazak.** Ako netko ode ili ga domaćin ukloni usred runde, runda se poništava bez bodova, a igra ide dalje s
ostalima. Bodovi mu ostaju u poretku. Tko je primljen usred igre, igra od sljedeće runde. Kad domaćin ode, soba
prelazi igraču koji je najdulje u njoj. Ako se domaćin ne javlja 60 sekundi, drugi igrač može preuzeti sobu.
Soba se zatvara kad u njoj nema nikoga ili kad 12 sati nema promjena.

**Sigurnost.** Riječ, uloge i glasove zna samo server; svakom igraču šalje samo ono što smije vidjeti. Kod ima
samo 10.000 mogućnosti, pa je broj pokušaja ograničen, a ulaz uvijek odobrava domaćin.

## API

Svi pozivi traže prijavu. Korisnik je istovremeno u najviše jednoj sobi (`current`). Svaki `POST` osim `leave`
vraća novo stanje; greška je 400 s `message` za igrača.

**Kako preglednik zna da se nešto promijenilo.** Dok je u sobi (ili čeka ulaz) i stranica je vidljiva, drži otvoren
WebSocket `/api/rooms/current/socket/`. Kroz njega ne ide stanje, nego samo verzija; stanje preglednik onda traži
sam preko `GET /api/rooms/current/?version=N`, pa svatko i dalje dobiva samo ono što smije vidjeti.

```jsonc
// server → preglednik
{"type": "changed", "version": 18}   // odmah po spajanju i nakon svake promjene sobe
{"type": "pong", "version": 18}      // odgovor na ping
// preglednik → server
{"type": "ping"}                     // svakih 10 s; to je "tu sam"
```

- Spojiti se može samo prijavljeni član otvorene sobe ili onaj tko čeka, i to samo s ove stranice (zaglavlje `Origin`).
  Ostali dobiju 403. Ping nakon što je igrač izašao ili uklonjen zatvara socket kodom 4403.
- Serverski dio: `apps/rooms/consumers.py`. Verzija raste samo u `room_version_raise`, a vijest ide tek kad se
  transakcija potvrdi, svim socketima sobe preko Redisa, pa i onima na drugim procesima.
- **Prisutnost.** Spajanje i ping bilježe da je igrač tu, isto kao prije svako pitanje za stanje. Tko 20 s nije
  viđen, odsutan je; domaćin nakon 60 s, i tada ga drugi može preuzeti. Skrivena stranica zatvara socket, pa se i
  dalje računa kao odsutnost.
- **Kad socketa nema** (veza pukne, proxy ga ne propušta): preglednik se ponovno spaja sve sporije (1 s, 2 s, 4 s …
  do 30 s), a u međuvremenu pita za stanje svake 3 s. Socket koji 25 s ništa ne javi smatra se mrtvim.

| Poziv | Tko | Tijelo |
|---|---|---|
| `GET /api/rooms/current/?version=N` | svatko | vraća `{"room": State \| null}`, ili 204 ako je verzija ista |
| `WebSocket /api/rooms/current/socket/` | član ili onaj tko čeka | vidi gore |
| `POST /api/rooms/` | svatko | `{"name"}` |
| `POST /api/rooms/join/` | svatko | `{"code", "name"}` |
| `POST /api/rooms/current/leave/` | član ili onaj tko čeka | `{}`, vraća 204 |
| `POST /api/rooms/current/members/` | domaćin | `{"member", "action": "accept" \| "decline" \| "remove"}` |
| `POST` ili `PATCH /api/rooms/current/settings/` | domaćin | `{"settings"?: {...}, "categories"?: [id]}`: postavke Uljeza, i djelomične; što nije poslano ostaje. Kriva vrijednost je 400 s `extra.field`, npr. `"points.hit"` |
| `POST /api/rooms/current/start/` | domaćin | `{"after": ključ zadnje runde \| null}`: prva ili sljedeća runda |
| `POST /api/rooms/current/ready/` | igrač | `{"round"}` |
| `POST /api/rooms/current/discuss/` | domaćin | `{"round", "ballot"}`: iz uloga ili ishoda u raspravu |
| `POST /api/rooms/current/voting/` | domaćin | `{"round", "ballot"}`: iz rasprave ili ishoda u glasanje |
| `POST /api/rooms/current/skip/` | domaćin | `{"round", "ballot"}`: iz uloga, rasprave ili ishoda na rezultate, bez bodova |
| `POST /api/rooms/current/vote/` | igrač u igri | `{"round", "ballot", "target"}` |
| `POST /api/rooms/current/guess/` | `judge` | `{"round", "guessed": bool}` |
| `POST /api/rooms/current/finish/` | domaćin | `{"game"}`: kraj igre, natrag u čekaonicu |
| `POST /api/rooms/current/claim/` | član | `{}`: preuzima sobu kad je domaćin odsutan |

`round` je ključ runde, a `ballot` redni broj glasanja koje je u tijeku ili slijedi (od 1). Zakašnjeli ili
ponovljeni dodir ne radi ništa i vraća trenutno stanje, bez greške.

```jsonc
// State. Tko još čeka, dobiva samo version, code, me i host; ostalo je prazno ili null (i settings, categories).
{
  "version": 17,                       // raste sa svakom promjenom, i kad se promijeni nečija odsutnost
  "server_now": "2026-01-01T12:00:00Z",
  "code": "0423",
  "me": {"member": 5, "status": "pending" | "accepted", "is_host": true},
  "host": {"name": "Ana", "away": false},
  "members": [{"id": 5, "name": "Ana", "color": 0, "is_host": true, "away": false}],
  "requests": [{"id": 9, "name": "Ivo", "avatar_url": ""}],   // samo domaćinu
  "settings": {"imposters": 1, "hints": true, "timer": null,   // postavke sobe za sljedeću rundu, potpune
               "points": {"hit": 1, "first": 1, "allCaught": 1, "civilOut": 2, "hidden": 2, "word": 2}},
  "categories": [1],
  "last_game": {"players": [...]} | null,                       // konačni poredak zadnje završene igre
  "game": {                                                     // null u čekaonici
    "key": "uuid", "rounds": 2,
    "settings": {...},                                          // kopija postavki kojom se igra boduje
    "players": [{"id": 31, "member": 5 | null, "name": "Ana", "color": 0, "points": 4}]
  },
  "round": {                           // null u čekaonici i nakon poništene runde
    "key": "uuid", "number": 3,
    "phase": "roles" | "discuss" | "vote" | "result" | "guess" | "board",
    "players": [{"player": 31, "name": "Ana", "color": 0}],     // seat je mjesto u ovom popisu, od 0
    "me": {"seat": 0, "role": "civilian" | "imposter", "secret": "riječ ili hint" | null} | null,
    "ready": [0], "voted": [2], "out": [1],                     // seats
    "ballot": 2,
    "timer": 3 | null,                                          // minute rasprave, kako je bilo pri dijeljenju
    "discussion_ms": 42000, "discussion_since": "…" | null,     // prije + od kad teče (s timerom: ove rasprave)
    "last_ballot": {"out": 1, "was_imposter": false, "counts": [{"seat": 1, "votes": 3}], "tied": [1, 2]} | null,
    "judge": 0 | null,
    "result": null | {                                          // tek u fazi board
      "skipped": false,                                         // true: winner je null, svi bodovi 0
      "winner": "civilians" | "imposters" | null, "word": {"id": 7, "text": "Pizza"}, "hints": ["okruglo"],
      "imposters": [2], "guessed": null, "points": [3, 1, 0],
      "ballots": [{"votes": [{"voter": 0, "target": 2}], "out": 2}]
    }
  }
}
```
