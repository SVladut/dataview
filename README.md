# VictoryCup — Ediția de iarnă

Site static pentru înscrierile competiției de karate, compatibil cu GitHub Pages. Fără framework sau dependențe JavaScript.

- Numărul sportivilor unici, al înscrierilor și al categoriilor cu minimum un sportiv.
- Toate categoriile, inclusiv cele goale. Click pe categorie pentru înscrieri.
- Numele sportivilor înscriși în fiecare categorie.
- Numele sportivilor sunt afișate cu majuscule în toate vederile, inclusiv membrii echipelor; datele sursă nu sunt modificate.
- Căutare după categorie sau sportiv și filtrare după categoriile populate.
- [Statistici pe cluburi](https://svladut.github.io/dataview/statistici.html): sportivi, probele fiecăruia și totaluri de plată în RON.

Interfața include filtre combinabile pentru probă (Kata, Kumite, Makiwara, Traseu), categoria feminin/masculin, format individual/echipe, Open/standard, starea înscrierilor și limite minime/maxime de sportivi. Căutarea poate fi limitată la codurile categoriilor sau la numele sportivilor. Sortarea funcționează după cod sau numărul de sportivi, în ambele sensuri. Filtrele active se pot elimina individual sau reseta împreună, iar URL-ul păstrează selecțiile pentru distribuirea unei căutări. Există și comanda de deschidere/închidere a tuturor rezultatelor. Numerele din taburile Toate/Feminin/Masculin respectă toate celelalte filtre și căutarea; fiecare tab arată câte rezultate ar avea dacă ar fi selectat.

Feminin/masculin și Open sunt proprietăți ale codurilor categoriilor publicate. Descrierile afișează „Makiwara” pentru MM și „Traseu” pentru T; codurile categoriilor rămân neschimbate.

Fiecare dintre cele 160 de categorii afișează denumirea completă, cu proba, feminin/masculin, grupa de vârstă și, unde se aplică, gradul. Un exemplu este „Kata Masculin 9–10 ani 10–9 KYU”. Catalogul din `public/category-names.js` folosește cele 80 de categorii din proiectul de înscrieri pentru ambele sexe. Denumirile sunt disponibile și în statisticile pe cluburi și în căutare. Sortarea și linkurile folosesc codurile din bază.

La probele eliminatorii, butonul „Bracket” deschide `bracket.html?category=COD`, cu un tablou eliminatoriu în roșu/albastru. Tragerea la sorți distribuie înscrișii în poziții și completează automat tururile libere; la Kata echipe, o echipă ocupă o singură poziție. Selectează un meci pregătit și apasă „Start meci”: pagina curentă devine panoul operatorului, iar o fereastră separată afișează meciul pentru public. La final, operatorul confirmă manual câștigătorul, care avansează în bracket. Se pot reseta rezultatele sau reface tragerea. Schimbarea unui câștigător anulează rezultatele dependente din tururile următoare. Tabloul ocupă fereastra și adaptează automat toate tururile la lățimea și înălțimea disponibile, fără derulare. În vizualizarea compactă apar numele, iar detaliile sunt disponibile la trecerea cursorului; membrii echipelor se deschid într-un dialog separat.

La Traseu, „Listă de start” deschide cronometrarea individuală. Operatorul pornește și oprește timpul cu Space, apoi introduce greșelile și salvează rezultatul. Fiecare greșeală adaugă 3 secunde. Ecranul public afișează sportivul curent, cine se pregătește și timpul final după animația penalizărilor. După salvarea tuturor timpilor, lista afișează clasamentul, iar publicul vede podiumul. Timpii se salvează în browser, la sutime de secundă. La timp final egal, au prioritate sportivii cu mai puține greșeli, apoi ordinea din lista de start. Sportivii de pe pozițiile 3 și 4 din clasament primesc locul 3 dacă sunt cel puțin patru participanți.

Panoul operatorului include scor +1/−1, cele șase marcaje K/HK/H pentru fiecare culoare, durate de 60/90/120 de secunde, pornire/oprire, ajustarea timpului și confirmarea câștigătorului. Fereastra publicului afișează numele, cluburile, scorurile, penalizările și timpul, cu roșu în stânga și albastru în dreapta; operatorul are orientarea opusă, ca în DevVisionScore. Fereastra publicului se mută pe monitorul HDMI, în modul desktop extins, și se activează „Ecran complet”. Ea este refolosită la următorul meci, păstrând poziția și fullscreen. Dacă browserul blochează deschiderea, permite pop-up-urile și folosește „Deschide ecranul public” din panoul operatorului. Scorurile și penalizările se comandă numai din panoul operatorului; timpul expirat nu desemnează automat un câștigător.

Zona „Urmează”, vizibilă operatorului și publicului, arată numele și cluburile următorului meci pregătit din aceeași categorie, în ordinea tururilor și a pozițiilor din bracket. Nu include tururi libere, meciuri deja încheiate sau participanți încă necunoscuți. După confirmarea câștigătorului, operatorul poate apăsa „Start meciul următor”; fereastra HDMI primește automat noii participanți și scorul nou. Până la confirmare, acel buton rămâne dezactivat. La ultimul meci, zona indică încheierea categoriei.

În panoul operatorului, `Space` pornește sau oprește cronometrul, `←` scade o secundă, iar `→` adaugă o secundă. Pentru albastru, `Z` adaugă un punct și `X` scade un punct. Pentru roșu, `,` adaugă un punct și `.` scade un punct. Avertismentele se bifează și se debifează de la stânga la dreapta cu `Q W E` și `A S D` pentru albastru, respectiv `I O P` și `J K L` pentru roșu.

Tragerea, rezultatele și meciurile în lucru se păstrează în stocarea locală a aceluiași browser, inclusiv după navigare și reîncărcare. Sincronizarea ferestrelor folosește notificări `BroadcastChannel`/`storage` și starea completă a meciului; cronometrul folosește un termen absolut pentru a evita deriva între ferestre. Aceste rezultate sunt locale laptopului și nu se scriu în MySQL. Refacerea tragerii sau schimbarea unui rezultat anterior invalidează sesiunile vechi afectate. Când lista participanților se schimbă, categoria își reconstruiește tragerea la următoarea încărcare.

Tragerea separă sportivii aceluiași club în ramuri cât mai îndepărtate: doi în jumătăți opuse (întâlnire posibilă doar în finală), trei–patru în sferturi diferite (cel mai devreme în semifinale), cinci–opt în optimi diferite etc. Fiecare club și numărul total de participanți sunt împărțite echilibrat la fiecare nivel al tabloului, inclusiv când există tururi libere. Întâlnirile timpurii apar doar când numărul sportivilor clubului le impune. Refacerea tragerii păstrează separarea și schimbă aleator pozițiile în interiorul acestor reguli. Numele cluburilor se compară fără diferențe de majuscule, spații sau diacritice; lipsa clubului nu grupează sportivii necunoscuți într-un singur club. Regula se aplică și echipelor cu același club.

La MKTEAM și FKTEAM, membrii sunt grupați după echipa stocată în baza de date. Numele echipei afișează clubul urmat de un număr, începând de la 1 pentru fiecare club din categorie. Un sportiv căutat într-o categorie pe echipe este afișat împreună cu membrii echipei lui.

Categoriile feminine sunt marcate cu roșu, iar cele masculine cu albastru. Codurile, indicatorii și contoarele folosesc aceste culori; etichetele text Feminin/Masculin rămân vizibile.

Tema implicită este dark. Butonul din antet comută între dark și light și păstrează preferința în browser. Filtrele sunt laterale pe desktop și pliabile pe mobil; taburile Toate/Feminin/Masculin oferă acces rapid la categorii. Tasta `/` activează căutarea. Antetul folosește un wordmark simplu, iar pagina nu afișează data/ora actualizării sau sloganuri introductive.

Fonturile Manrope și Barlow Condensed sunt găzduite local în `public/fonts/`, împreună cu licențele OFL. Site-ul nu apelează servicii externe de fonturi. Vizualul abstract al tatamiului este SVG inclus în pagină și se adaptează ambelor teme. Filtrele desktop sunt compacte, iar panoul se limitează la înălțimea disponibilă a ferestrei, cu derulare internă atunci când este necesar.

## Pornire locală

Cu Python 3 și Node.js 24 instalate:

```powershell
npm start
```

Deschide http://127.0.0.1:4173. Fișierele trebuie servite prin HTTP, deoarece aplicația încarcă JSON prin `fetch`.

```powershell
npm run check
```

## Datele din MySQL

Site-ul funcționează integral pe **GitHub Pages**, fără un server API separat. **GitHub Actions interoghează MySQL la aproximativ 5 minute**, generează JSON și publică noua versiune. Browserul folosește GET pe `data/registrations.json`; momentul citirii rămâne în JSON pentru validare, fără afișare în pagină. Programarea GitHub poate avea întârzieri; datele nu se schimbă sincron cu fiecare modificare MySQL.

Conexiunea este configurată în secretul repository-ului **`VICTORYCUP_DB_CONFIG`**, un obiect JSON cu `host`, `port`, `user`, `password`, `database` și `ssl_ca_pem` (conținutul certificatului). Secretul este disponibil doar pasului de export; nu este inclus în fișierele publicate. Conexiunea folosește TLS și tranzacții read-only.

Workflow-ul folosește `--athlete-names-only --club-statistics`: publică numele, cluburile, înscrierile în categorii, gruparea pe echipe și totalurile agregate de plată pe club. Nu publică vârste, greutăți, grade, sex, contacte, sume individuale sau starea achitării fiecărui sportiv. Datele publicate sunt accesibile tuturor vizitatorilor site-ului.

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

Scriptul citește într-o tranzacție read-only, verifică certificatul prin CA-ul furnizat (modul MySQL `VERIFY_CA`) și înlocuiește atomic `public/data/registrations.json`. Nu modifică baza de date. CA-ul CloudClusters nu include hostname-ul public, de aceea verificarea se face prin CA. Parola, `.env`, certificatele și driverul local sunt ignorate de Git.

Pentru actualizare locală, rulează din nou exportul. Pentru actualizare online imediată, folosește **Actions → Publică VictoryCup pe GitHub Pages → Run workflow**; altfel rulează programarea automată. Datele generate în Actions se publică direct în artifactul Pages, fără commituri repetate în repository.

## GitHub Pages

Workflow-ul `.github/workflows/pages.yml` citește baza, verifică aplicația și publică **doar `public/`** la fiecare push pe `main`, la aproximativ 5 minute sau la pornire manuală. În repository, **Settings → Pages → Build and deployment → Source → GitHub Actions**. Lipsa exportului sau o eroare MySQL oprește publicarea și păstrează ultima versiune funcțională.

În repository-urile publice GitHub poate dezactiva programarea după 60 de zile fără activitate. Aceasta se poate reactiva din Actions. [Documentația programărilor GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Adresa pentru repository-ul curent este https://svladut.github.io/dataview/ după o publicare reușită. Toate resursele au căi relative, compatibile cu subdirectorul `/dataview/`.

Documentație: [configurarea GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
