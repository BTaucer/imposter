# Bodovanje

Kako se dijele bodovi u jednoj rundi i zašto baš tako. Pravila su na dva mjesta u kodu, u Pythonu
(server) i u TypeScriptu (igra na jednom mobitelu radi i bez interneta). Oba moraju proći iste
primjere iz [`scoring-cases.json`](scoring-cases.json). Tko mijenja pravilo, mijenja sve troje.

## Tijek runde

1. Svatko vidi svoju ulogu: civil dobije riječ, uljez svoj hint. Uljezi ne znaju tko je drugi uljez.
2. Rasprava.
3. **Tajno glasanje.** Glasa svatko tko je još u igri, za nekog drugog tko je još u igri.
   Svi imaju isto pitanje i jedan glas.
4. Ispada osoba s najviše glasova i igra objavi je li bila uljez. Kod izjednačenja za jednim
   mobitelom odlučuje grupa, a online slučaj (domaćin bi mogao biti uljez).
5. Runda završava kad su uhvaćeni svi uljezi (pobjeda civila) ili kad civila u igri više nema više
   nego uljeza (pobjeda uljeza). Inače se vraća na raspravu.
6. Ako je u rundi samo jedan uljez i uhvaćen je, naglas pogađa riječ prije nego što se otkrije.
7. Otkrivaju se riječ, uloge, glasovi i bodovi.

Runda se može preskočiti, npr. zbog loše riječi: u raspravi ili nakon glasanja koje je nije završilo, a online i
dok se gledaju uloge (samo domaćin). Riječ i uljezi se otkriju, nitko ne dobiva bodove i runda se ne sprema.

## Bodovi

| Civil (najviše 3) | |
|---|---|
| Glasao za nekog uljeza, u bilo kojem glasanju | +1 |
| Glasao za uljeza već u prvom glasanju | još +1 |
| Svi uljezi uhvaćeni (dobivaju svi civili, i izbačeni) | +1 |

| Uljez | |
|---|---|
| U glasanju je izbačen civil, a on ostaje u igri (broji se najviše dvaput) | +2 |
| Neotkriven do kraja runde | +2 |
| Samo s 1 uljezom: uhvaćen, ali pogodi riječ | +2 |

Ovo su zadane vrijednosti. U postavkama Uljeza (`points`, vidi [game-settings.md](game-settings.md)) svaki se
razlog može drukčije bodovati (`hit`, `first`, `allCaught`, `civilOut`, `hidden`, `word`, redom kao u tablicama);
pravila ostaju ista. Primjeri u `scoring-cases.json` vrijede za zadane vrijednosti.

## Zašto

- **Osobni bod za dobar glas.** Prije su svi civili dobivali isto. Tko sam prozre uljeza sada je
  nagrađen i kad ga ostali ne poslušaju.
- **Prvi glas vrijedi više.** Tada se najmanje zna, pa je pogodak najteži.
- **Uljez skuplja bodove za svako glasanje.** Na velikom stolu ima puno glasanja i gotovo nikad ne
  preživi sva. Kad se gledao samo kraj, s 8 igrača je dobivao 0,05 bodova po rundi, a civil 0,98.
- **Samo kad ispadne civil.** Ako ispadne drugi uljez, preživjeli nije nikoga prevario. Tako se ni
  izdaja partnera gotovo ne isplati.
- **Najviše dva preživljena glasanja.** Inače bi jedna duga runda odlučila cijelu partiju.
- **Nema boda za prepoznavanje drugog uljeza.** Da ga nosi glas protiv njega, uljezu bi se isplatilo izdati
  ga. Zasebno pitanje "Sumnjam još na" to rješava, ali je zbunjivalo igrače, pa je izbačeno.
- **Riječ se pogađa samo s jednim uljezom.** S više njih izbačeni bi naglas odao riječ onome koji još
  igra, a drugi bi do svog pogađanja čuo više od prvog.
- **Nagrada za riječ ne ovisi o broju igrača.** Na većem stolu uljez čuje više tragova, pa je lakše.
- **Civil dobiva isto bez obzira na broj uljeza.** S bodom za svakog uljeza civili su previše odskakali.

Zbroj bodova nije nula i ne mora biti: za poredak su važne samo razlike. Uloge su nasumične, pa svi
unaprijed imaju jednake izglede. Cilj je da obje uloge u prosjeku nose podjednako.

## Što je izmjereno

Računalna simulacija, prosjek bodova po rundi za društvo srednje vještine:

| Igrača / uljeza | Uljez | Civil |
|---|---|---|
| 4 / 1 | 2,08 | 2,28 |
| 8 / 1 | 2,19 | 2,09 |
| 5 / 2 | 1,62 | 2,27 |
| 6 / 2 | 1,46 | 2,49 |
| 8 / 2 | 1,30 | 2,51 |
| 10 / 3 | 1,28 | 2,65 |

S jednim uljezom uloge su izjednačene. S 2 ili više uljezi zaostaju za otprilike 1 bod po rundi, što je cijena
jednostavnijeg glasanja. Uloge su nasumične, pa to nikome unaprijed ne šteti.

To je model s pretpostavljenim ponašanjem, a ne mjerenje pravih partija. Pretpostavlja npr. da
uhvaćeni uljez pogodi riječ u 45 % slučajeva. Društvo koje slabo otkriva daje prednost uljezima, a
vrlo dobro civilima; fiksni bodovi to ne mogu ispraviti. Prave runde se spremaju u bazu, pa se brojke
kasnije mogu provjeriti i ugoditi.
