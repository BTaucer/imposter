// The texts of the "Kako se igra" page. /llms.txt and the structured data repeat them, so they
// are written only here. The rules themselves are described in docs/scoring.md.

export const INTRO =
  "Imposter je društvena igra riječi za 3 do 12 igrača. Svi dobiju istu tajnu riječ, osim uljeza (impostera), koji je ne zna i mora glumiti da je zna. Igrači razgovaraju o riječi, a zatim tajno glasaju tko je uljez."

export const STEPS: { title: string; text: string }[] = [
  { title: "Podjela uloga", text: "Svatko nasamo pogleda svoju ulogu. Civili vide tajnu riječ. Uljez vidi samo hint, jednu povezanu riječ, a hint se može i isključiti." },
  { title: "Rasprava", text: "Igrači opisuju riječ. Reci dovoljno da ti civili vjeruju, ali ne toliko da uljez shvati o čemu je riječ." },
  { title: "Tajno glasanje", text: "Svatko glasa za osobu koju smatra uljezom. Ispada igrač s najviše glasova i igra objavi je li bio uljez." },
  { title: "Kraj runde", text: "Civili pobjeđuju kad uhvate sve uljeze. Uljezi pobjeđuju kad civila u igri više nema više nego uljeza. Inače se rasprava nastavlja." },
  { title: "Zadnja prilika", text: "Ako je u rundi samo jedan uljez i uhvaćen je, smije pogađati riječ. Ako pogodi, dobiva bodove." },
]

export const QUESTIONS: { question: string; answer: string }[] = [
  { question: "Koliko igrača treba za Imposter?", answer: "Najmanje 3, a najviše 12. S više igrača može biti i više uljeza." },
  { question: "Može li se igrati na jednom mobitelu?", answer: "Da. Mobitel ide ukrug oko stola i svatko nasamo pogleda svoju ulogu. Prijavljuje se samo vlasnik mobitela." },
  { question: "Kako se igra online?", answer: "Jedan igrač otvori sobu, pošalje ostalima link ili im kaže kod od 4 znamenke, a oni uđu na svojim mobitelima. Razgovarate uživo ili preko poziva, a igra dijeli uloge, broji glasove i vodi bodove." },
  { question: "Je li igra besplatna?", answer: "Da. Za igranje je potrebna samo prijava Google računom." },
  { question: "Treba li instalirati aplikaciju?", answer: "Ne. Igra radi u pregledniku na mobitelu, tabletu i računalu." },
  { question: "Tko je uljez, a tko imposter?", answer: "To je ista uloga. Imposter je engleski naziv za uljeza ili varalicu: igrača koji ne zna tajnu riječ." },
]
