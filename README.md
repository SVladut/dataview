# VictoryCup — Ediția de iarnă

Aplicație pentru înscrieri, arbitraj, rezultate și diplome, servită de Spring Boot.

## Backend online pe Render

Proiectul Spring Boot este în `backend/backendSportData/backendSportData`. Aplicația servește interfața și API-ul de la aceeași adresă. Baza MySQL existentă **`v_iarna`** păstrează catalogul, statisticile, tragerile, scorurile, timpii, ecranele publice, diplomele PDF și starea imprimării. Flyway gestionează tabelele `victorycup_registrations`, `victorycup_category_state`, `victorycup_displays` și `victorycup_diplomas`.

- Importă `render.yaml` ca Blueprint. În **Environment** setează `VICTORYCUP_DB_CONFIG` cu `host`, `port`, `user`, `password`, `database` și `ssl_ca_pem` în format JSON. Spring Boot citește conexiunea din `application.properties` și verifică certificatul MySQL față de CA-ul furnizat. Configurarea JDBC directă acceptă `JDBC_URL`, `DB_USER` și `DB_PASSWORD`. Contul MySQL are nevoie de citire în tabelele de înscrieri și de plăți, plus permisiuni de migrare și de citire/scriere în tabelele VictoryCup. Permite conexiunile din Render la serverul MySQL. [Variabile de mediu în Render](https://render.com/docs/configure-environment-variables) · [Adresele outbound Render](https://render.com/docs/outbound-ip-addresses) · [TLS MySQL](https://dev.mysql.com/doc/connector-j/en/connector-j-server-authentication.html)
- Setează `OPERATOR_KEY` la codul pe care operatorul îl introduce în interfață la prima modificare. Pentru acces direct cu token Bearer, cheia trebuie să aibă cel puțin 24 de caractere. Configurează o cheie aleatoare distinctă de cel puțin 24 de caractere în `PRINT_AGENT_KEY` dacă folosești agentul Java pentru printare.
- `GET /api/registrations` și `GET /api/statistics` citesc direct tabelele de înscrieri și plăți la fiecare cerere. Paginile deschise cer datele la fiecare 12 secunde și în momentul revenirii în tab.
- La confirmarea finalei sau după salvarea ultimului timp de Traseu, serverul generează în aceeași tranzacție un PDF A4 orizontal (297 × 210 mm) pe categorie, pentru diplomele pretipărite Victory Cup Winter Edition 2026. Pe fiecare pagină albă apar numai trei rânduri negre centrate în chenar: **LOCUL X**, categoria și numele sportivului, toate cu majuscule. Clubul și data rămân în evidență. Fiecare membru al unei echipe medaliate are propria pagină cu locul echipei. PDF-ul este salvat în MySQL și apare în panoul **Diplome PDF**, alături de starea imprimării.
- Setează variabila GitHub Actions `VICTORYCUP_RENDER_URL` la adresa HTTPS a serviciului. Adresele GitHub Pages redirecționează către aceeași aplicație.

### Răspunsurile de feedback

Formularul public este la `/feedabck`. Pagina `/viewfeedback` afișează răspunsurile din `v_iarna.feedback`, începând cu cele mai recente. Accesul cere parola configurată în variabila `FEEDBACK_VIEW_PASSWORD` din serviciul Render sau din fișierul local `.env.properties`.

### Gestionarea înscrierilor din interfață

În lista sportivilor, **Șterge sportivul din categorie** elimină doar înscrierea selectată. **Adaugă sportiv** apare în fiecare categorie și în fiecare grupă și permite alegerea unui sportiv existent sau introducerea unui nume și club nou. La categoriile pe echipe se alege și echipa. Adăugarea și ștergerea cer codul operatorului la fiecare operație, chiar dacă există o sesiune autentificată. Plățile se gestionează separat.

Dacă există deja o tragere, adăugarea o reface și o publică automat; într-o categorie împărțită se reface doar grupa selectată. Lista de start la Traseu se actualizează în aceeași tranzacție. Modificările sunt permise înainte de începerea meciurilor sau probelor categoriei ori grupei afectate, verifică reviziile și păstrează celelalte grupe. Ștergerea poate elimina și un sportiv rămas în componența salvată după ștergerea manuală din tabelele sursă.

Înscrierile adăugate și retrase se păstrează în `victorycup_athlete_adjustments`, prin migrarea Flyway V8. Citirea catalogului aplică aceste modificări peste sursă și recalculează statisticile. Adăugările au origini distincte pentru a păstra înscrierile mutate anterior; componențele înlocuite se arhivează în `victorycup_split_history`.

### Printarea din browser

Codul de acces inițial pentru fereastra de printare este `1234` și poate fi schimbat prin `PRINT_DESK_CODE` pe Render. Această sesiune are acces doar la diplome.

Pe calculatorul configurat pentru printare, apasă **Printare diplome** în meniul de jos sau **Printează diplome** în panoul de scor. Apasă **Pornește preluarea** în fereastra VictoryCup și las-o deschisă. La fiecare trei secunde, pagina consultă MySQL prin API. Fiecare document este rezervat unei singure ferestre și este imprimat din PDF-ul salvat, cu toate paginile sale. Fișierele trimise browserului așteaptă confirmarea exemplarului în listă. Poți repune în coadă documentele care nu au ajuns la imprimantă.

Fila standard permite consultarea listei și descărcarea PDF-urilor. Fereastra de printare pornește Microsoft Edge cu un profil dedicat și cu `--kiosk-printing`. Scurtătura **VictoryCup – Printare** și asocierea Windows `victorycup-print:` deschid `/printare.html?mod=automat` cu `--app`. Configurarea se face o dată pe fiecare calculator de printare.

Pentru hârtia pretipărită folosește **A4, orizontal, o singură față, 100%, fără margini și fără antete/subsoluri**. După închiderea ferestrei dedicate, poți configura profilul Edge din rădăcina proiectului cu `powershell -ExecutionPolicy Bypass -File .\scripts\configure-diploma-print.ps1`. Scriptul păstrează ultima imprimantă selectată și salvează o copie a setărilor înainte de modificare. În imprimantă și în driver, tava trebuie să aibă tot A4, cu tipul de hârtie încărcat efectiv. Verifică mai întâi o pagină de probă pentru aliniere; imaginea decorativă este deja pe hârtie și nu este inclusă în PDF.

PDF-urile existente păstrează formatul în care au fost salvate. Pentru a le trece pe modelul nou, deschide **Refă diploma**, verifică **Previzualizează modificările**, apoi **Salvează și pune în coadă**; salvarea este permisă și fără corecții ale datelor.

În listă, **Previzualizează** deschide PDF-ul salvat direct în pagină, cu navigare între diplome și mărire, fără descărcare. **Refă diploma** încarcă numele, clubul și locul fiecărui sportiv, plus categoria și data. **Previzualizează modificările** arată corecțiile fără salvare; **Salvează și pune în coadă** regenerează PDF-ul și îl pregătește pentru imprimare. Aceleași acțiuni sunt disponibile în panoul **Diplome PDF**. Corecțiile nu schimbă scorurile sau clasamentul competiției.

Versiunea anterioară și starea ei de imprimare se păstrează în `victorycup_diploma_edits`. Editorul verifică revizia pentru a nu suprascrie corecțiile altui operator. Înainte de refacerea unui exemplar aflat la imprimantă, confirmă starea lui în listă. În fereastra dedicată, editarea oprește preluarea automată; o poți reporni după salvare.

### Agentul Java opțional

Construiește JAR-ul cu `mvnw.cmd package` din folderul proiectului Spring Boot. Copiază JAR-ul din `target` pe calculatorul cu imprimanta instalată. Folosește Java 17 sau mai nou și rulează în PowerShell:

```powershell
java -jar .\backendSportData-0.0.1-SNAPSHOT.jar print-agent --list-printers
$env:VICTORYCUP_API_URL = 'https://adresa-aplicatiei.onrender.com'
$env:VICTORYCUP_PRINTER = 'Numele exact listat mai sus'
$env:PRINT_AGENT_KEY = 'Cheia agentului configurată pe Render'
java -jar .\backendSportData-0.0.1-SNAPSHOT.jar print-agent
```

Agentul verifică la fiecare minut. Rezervă o diplomă, descarcă PDF-ul și îl trimite imprimantei configurate. `printed` devine adevărat când sistemul de printare acceptă lucrarea. Dacă agentul pierde confirmarea după începerea unei lucrări, documentul poate fi verificat în **Diplome PDF** înainte de o reluare. Corectarea podiumului înlocuiește în coadă versiunea care încă așteaptă.

### Verificări locale

`npm run check` verifică interfața și regulile competiției. `mvnw.cmd package` verifică backendul și diplomele. Pentru un MySQL local de test, pornește aplicația pe portul 18080 cu profilul `SPRING_PROFILES_ACTIVE=catalog-fixture` și cu `JDBC_URL`, `DB_USER`, `DB_PASSWORD`, `OPERATOR_KEY` și `PRINT_AGENT_KEY` configurate. Din rădăcina repo-ului rulează `node tests/online-api.mjs`. Scriptul importă temporar înscrieri fictive în instanța locală și simulează acceptarea PDF-urilor în coada de printare.

- Numărul sportivilor unici, al înscrierilor și al categoriilor cu minimum un sportiv.
- Toate categoriile, inclusiv cele goale. Click pe categorie pentru înscrieri.
- Numele sportivilor înscriși în fiecare categorie.
- Numele sportivilor sunt afișate cu majuscule în toate vederile, inclusiv membrii echipelor; datele sursă nu sunt modificate.
- Căutare după categorie sau sportiv și filtrare după categoriile populate.
- [Statistici pe cluburi](https://svladut.github.io/dataview/statistici.html): sportivi, probele fiecăruia și totaluri de plată în RON.

Interfața include filtre combinabile pentru probă (Kata, Kumite, Makiwara, Traseu), categoria feminin/masculin, format individual/echipe, Open/standard, starea înscrierilor și limite minime/maxime de sportivi. Căutarea poate fi limitată la codurile categoriilor sau la numele sportivilor. Sortarea funcționează după cod sau numărul de sportivi, în ambele sensuri. Filtrele active se pot elimina individual sau reseta împreună, iar URL-ul păstrează selecțiile pentru distribuirea unei căutări. Există și comanda de deschidere/închidere a tuturor rezultatelor. Numerele din taburile Toate/Feminin/Masculin respectă toate celelalte filtre și căutarea; fiecare tab arată câte rezultate ar avea dacă ar fi selectat.

Feminin/masculin și Open sunt proprietăți ale codurilor categoriilor publicate. Descrierile afișează „Makiwara” pentru MM și „Traseu” pentru T; codurile categoriilor rămân neschimbate.

Fiecare dintre cele 160 de categorii afișează denumirea completă, cu proba, feminin/masculin, grupa de vârstă și, unde se aplică, gradul. Un exemplu este „Kata Masculin 9–10 ani 10–9 KYU”. Catalogul din `public/category-names.js` folosește cele 80 de categorii din proiectul de înscrieri pentru ambele sexe. Denumirile sunt disponibile și în statisticile pe cluburi și în căutare. Sortarea și linkurile folosesc codurile din bază.

La probele eliminatorii, butonul „Bracket” deschide panoul operatorului. „Publică tragerea” distribuie participanții și salvează pozițiile oficiale în `victorycup_category_state.document.draw`. La Kata echipe, fiecare echipă ocupă o singură poziție. Din **Setări → Brackets**, oricine poate consulta aceeași tragere, cu scoruri și câștigători pe măsură ce se salvează. „Refă tragerea” preia înscrierile la zi și, după confirmare, publică automat noua tragere oficială și resetează scorurile și rezultatele categoriei. Resetarea separată a rezultatelor păstrează pozițiile din tragerea publicată. Operatorul confirmă manual câștigătorul, care avansează în bracket. Schimbarea unui câștigător anulează rezultatele dependente din tururile următoare. Tabloul se adaptează la fereastră, iar membrii echipelor se deschid într-un dialog separat.

La Traseu, „Listă de start” deschide cronometrarea individuală. Operatorul pornește și oprește timpul cu Space, apoi introduce greșelile și salvează rezultatul. Fiecare greșeală adaugă o secundă. Ecranul public afișează sportivul curent, cine se pregătește și timpul final după animația penalizărilor. După salvarea tuturor timpilor, lista afișează clasamentul, iar publicul vede podiumul. Timpii sunt salvați în MySQL și afișați la sutime de secundă. La timp final egal, au prioritate sportivii cu mai puține greșeli, apoi ordinea din lista de start. Sportivii de pe pozițiile 3 și 4 primesc locul 3 dacă sunt cel puțin patru participanți.

Panoul operatorului include scor +1/−1, cele șase marcaje K/HK/H pentru fiecare culoare, durate de 60/90/120 de secunde, pornire/oprire, ajustarea timpului și confirmarea câștigătorului. Fereastra publicului afișează numele, cluburile, scorurile, penalizările și timpul, cu roșu în stânga și albastru în dreapta; operatorul are orientarea opusă, ca în DevVisionScore. Fereastra publicului se mută pe monitorul HDMI, în modul desktop extins, și se activează „Ecran complet”. Ea este refolosită la următorul meci, păstrând poziția și fullscreen. Dacă browserul blochează deschiderea, permite pop-up-urile și folosește „Deschide ecranul public” din panoul operatorului. Scorurile și penalizările se comandă numai din panoul operatorului; timpul expirat nu desemnează automat un câștigător.

Zona „Urmează”, vizibilă operatorului și publicului, arată numele și cluburile următorului meci pregătit din aceeași categorie, în ordinea tururilor și a pozițiilor din bracket. Nu include tururi libere, meciuri deja încheiate sau participanți încă necunoscuți. După confirmarea câștigătorului, operatorul poate apăsa „Start meciul următor”; fereastra HDMI primește automat noii participanți și scorul nou. Până la confirmare, acel buton rămâne dezactivat. La ultimul meci, zona indică încheierea categoriei.

În panoul operatorului, `Space` pornește sau oprește cronometrul, `←` scade o secundă, iar `→` adaugă o secundă. Pentru albastru, `Z` adaugă un punct și `X` scade un punct. Pentru roșu, `,` adaugă un punct și `.` scade un punct. Avertismentele se bifează și se debifează de la stânga la dreapta cu `Q W E` și `A S D` pentru albastru, respectiv `I O P` și `J K L` pentru roșu.

În bracketul unei categorii eliminatorii, operatorul poate alege **Împarte în grupe** înainte de a deschide meciurile. Participanții sunt distribuiți cât mai egal, iar sportivii sau echipele aceluiași club sunt răspândiți între grupe. De exemplu, 20 de sportivi la FKAT5 pot forma FKAT5A–FKAT5D, cu câte cinci sportivi. Componența și toate tragerile se salvează în aceeași tranzacție MySQL și apar în **Setări → Brackets**. Când operatorul apasă **Refă tragerea** într-o subgrupă, numai ordinea din acea grupă se reface, folosind componența salvată. Fiecare grupă are propriile scoruri, rezultate și diplome.

Din lista grupelor, **Anulează împărțirea** retrage grupele după confirmarea operatorului. Se republică tragerea categoriei de dinainte de împărțire, dacă a fost salvată. În lipsa ei, categoria revine în așteptarea tragerii. Tragerile și scorurile subgrupelor sunt arhivate în MySQL, iar diplomele lor în așteptare ies din coada de tipărire. Operatorul poate împărți din nou categoria cu alt număr de grupe.

Tragerea, rezultatele și meciurile în lucru sunt comune tuturor dispozitivelor. Fiecare salvare verifică revizia categoriei. Dacă doi operatori salvează din aceeași revizie, serverul acceptă prima modificare, iar celălalt operator reîncarcă starea și poate repeta acțiunea. Cronometrele se raportează la ceasul serverului.

„Link public” deschide afișajul și pe alt dispozitiv. Afișajul urmărește implicit Tatami 1. Pentru un al doilea tatami, pornește navigarea operatorului cu `/?tatami=2` și deschide `/score.html?view=public&tatami=2` pentru spectatori.

Tragerea separă sportivii aceluiași club în ramuri cât mai îndepărtate: doi în jumătăți opuse (întâlnire posibilă doar în finală), trei–patru în sferturi diferite (cel mai devreme în semifinale), cinci–opt în optimi diferite etc. Fiecare club și numărul total de participanți sunt împărțite echilibrat la fiecare nivel al tabloului, inclusiv când există tururi libere. Întâlnirile timpurii apar doar când numărul sportivilor clubului le impune. Refacerea tragerii păstrează separarea și schimbă aleator pozițiile în interiorul acestor reguli. Numele cluburilor se compară fără diferențe de majuscule, spații sau diacritice; lipsa clubului nu grupează sportivii necunoscuți într-un singur club. Regula se aplică și echipelor cu același club.

La MKTEAM și FKTEAM, membrii sunt grupați după echipa stocată în baza de date. Numele echipei afișează clubul urmat de un număr, începând de la 1 pentru fiecare club din categorie. Un sportiv căutat într-o categorie pe echipe este afișat împreună cu membrii echipei lui.

Categoriile feminine sunt marcate cu roșu, iar cele masculine cu albastru. Codurile, indicatorii și contoarele folosesc aceste culori; etichetele text Feminin/Masculin rămân vizibile.

Tema implicită este dark. Butonul din antet comută între dark și light și păstrează preferința în browser. Filtrele sunt laterale pe desktop și pliabile pe mobil; taburile Toate/Feminin/Masculin oferă acces rapid la categorii. Tasta `/` activează căutarea. Antetul folosește un wordmark simplu, iar pagina nu afișează data/ora actualizării sau sloganuri introductive.

Fonturile Manrope și Barlow Condensed sunt găzduite local în `public/fonts/`, împreună cu licențele OFL. Site-ul nu apelează servicii externe de fonturi. Vizualul abstract al tatamiului este SVG inclus în pagină și se adaptează ambelor teme. Filtrele desktop sunt compacte, iar panoul se limitează la înălțimea disponibilă a ferestrei, cu derulare internă atunci când este necesar.

## Pornire locală

Cu Java, Node.js 24 și o instanță MySQL de test configurată:

```powershell
Push-Location backend/backendSportData/backendSportData
.\mvnw.cmd package
Pop-Location
npm start
```

Deschide http://127.0.0.1:8080. Spring Boot citește și `.env.properties` din directorul de pornire, dacă fișierul există. Fișierul este ignorat de Git și poate conține `VICTORYCUP_DB_CONFIG`. Pentru verificările care importă înscrieri fictive, pornește o instanță separată conectată la un MySQL de test.

```powershell
npm run check
```

## Datele din MySQL

API-ul publică numele, cluburile, înscrierile în categorii, gruparea pe echipe și totalurile agregate de plată pe club. Vârsta și sexul sunt folosite intern pentru deduplicare. Datele publicate sunt accesibile vizitatorilor site-ului.

Totalul fiecărui club este suma `suma` din `plati` plus `suma` din `plati_echipe`, în RON. Acesta include sumele achitate și nu reprezintă soldul neachitat. Sumele sunt păstrate ca numere întregi de bani pentru a evita erorile de virgulă mobilă. Cluburile sunt normalizate după spații, majuscule și diacritice; lipsa sumelor este afișată distinct de o sumă efectivă de zero. Cluburile cu taxe înregistrate, dar fără sportivi în export, rămân vizibile.

În statistici, numărul probelor unui sportiv reprezintă numărul categoriilor distincte în care este înscris, inclusiv cele pe echipe. Probele sunt afișate și prin codurile lor, cu linkuri către pagina de categorii.

Opțiunea `--summary-only` rămâne disponibilă pentru un export care conține exclusiv statistici.

Exportul citește tabelele de categorii din `v_iarna` (`MKAT`, `FKAT`, `MKU`, `FKU`, variantele `OPEN`, `MMM`, `FMM`, `MT`, `FT`, `MKTEAM`, `FKTEAM`) și totalurile pe club din `plati`/`plati_echipe`. Tabelul contactelor nu este citit. Numele categoriilor sunt codurile exacte din bază.

Fiecare tabel are ID-uri locale. Un sportiv este identificat între categorii prin **nume + club + vârstă + sex**, normalizate pentru diacritice, majuscule și spații. Doi sportivi cu aceleași patru valori vor fi considerați o singură persoană; diferențele de scriere care nu sunt eliminate de normalizare pot produce persoane distincte. Membrii echipelor sunt incluși în total. Greutatea și gradul aparțin înscrierii și nu schimbă identitatea sportivului.

Instalează driverul local (director ignorat de Git):

```powershell
python -m pip install --target .tools/python -r requirements.txt
```

Configurează variabilele sesiunii PowerShell; parola se cere interactiv și nu trebuie pusă în comandă sau în repository:

```powershell
$env:DB_HOST = 'hostname-ul-mysql'
$env:DB_PORT = 'portul-mysql'
$env:DB_USER = 'utilizatorul-mysql'
$env:DB_NAME = 'v_iarna'
$env:DB_SSL_CA = (Resolve-Path ./ca.pem).Path
python scripts/export_data.py --athlete-names-only --club-statistics
npm run check
```

Scriptul citește într-o tranzacție read-only, verifică certificatul prin CA-ul furnizat (modul MySQL `VERIFY_CA`) și înlocuiește atomic `tests/fixtures/registrations.json`. CA-ul CloudClusters folosește verificarea prin CA. Parola, `.env`, certificatele și driverul local sunt ignorate de Git.

Exportul local rămâne disponibil pentru verificări și rapoarte.

## GitHub Pages

Workflow-ul `.github/workflows/pages.yml` verifică aplicația și publică redirecționările la un push pe `main` sau la pornire manuală. În repository, alege **Settings → Pages → Build and deployment → Source → GitHub Actions**. Linkurile existente din subdirectorul `/dataview/` își păstrează parametrii la redirecționare.

Documentație: [configurarea GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
