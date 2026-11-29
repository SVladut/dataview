# VictoryCup — Ediția de iarnă

Site static pentru înscrierile competiției de karate, compatibil cu GitHub Pages. Fără framework sau dependențe JavaScript.

- Numărul sportivilor unici, al înscrierilor și al categoriilor cu minimum un sportiv.
- Toate categoriile, inclusiv cele goale. Click pe categorie pentru înscrieri.
- Numele sportivilor înscriși în fiecare categorie.
- Căutare după categorie sau sportiv și filtrare după categoriile populate.

Interfața include filtre combinabile pentru probă (Kata, Kumite, MM, T), categoria feminin/masculin, format individual/echipe, Open/standard, starea înscrierilor și limite minime/maxime de sportivi. Căutarea poate fi limitată la codurile categoriilor sau la numele sportivilor. Sortarea funcționează după cod sau numărul de sportivi, în ambele sensuri. Filtrele active se pot elimina individual sau reseta împreună, iar URL-ul păstrează selecțiile pentru distribuirea unei căutări. Există și comanda de deschidere/închidere a tuturor rezultatelor.

Feminin/masculin și Open sunt proprietăți ale codurilor categoriilor publicate; nu necesită publicarea datelor personale suplimentare ale sportivilor. Codurile MM și T sunt păstrate ca atare, deoarece baza nu include denumirile complete ale acestor probe.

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

Workflow-ul folosește `--athlete-names-only`: publică statisticile și **numele sportivilor înscriși în fiecare categorie**. Listele se deschid prin click pe categorie, iar căutarea funcționează după categorie sau numele sportivului. Nu publică cluburi, vârste, greutăți, grade, sex sau gruparea sportivilor în echipe. Datele publicate sunt accesibile tuturor vizitatorilor site-ului.

Opțiunea `--summary-only` rămâne disponibilă pentru un export care conține exclusiv statistici.

Exportul folosește doar tabelele de categorii din `v_iarna` (`MKAT`, `FKAT`, `MKU`, `FKU`, variantele `OPEN`, `MMM`, `FMM`, `MT`, `FT`, `MKTEAM`, `FKTEAM`). Tabelele cu plăți și contacte nu sunt exportate. Numele categoriilor sunt codurile exacte din bază; aceasta nu conține un nomenclator cu descrierile lor complete.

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
python scripts/export_data.py --athlete-names-only
npm run check
```

Scriptul citește într-o tranzacție read-only, verifică certificatul prin CA-ul furnizat (modul MySQL `VERIFY_CA`) și înlocuiește atomic `public/data/registrations.json`. Nu modifică baza de date. CA-ul CloudClusters nu include hostname-ul public, de aceea verificarea se face prin CA. Parola, `.env`, certificatele și driverul local sunt ignorate de Git.

Pentru actualizare locală, rulează din nou exportul. Pentru actualizare online imediată, folosește **Actions → Publică VictoryCup pe GitHub Pages → Run workflow**; altfel rulează programarea automată. Datele generate în Actions se publică direct în artifactul Pages, fără commituri repetate în repository.

## GitHub Pages

Workflow-ul `.github/workflows/pages.yml` citește baza, verifică aplicația și publică **doar `public/`** la fiecare push pe `main`, la aproximativ 5 minute sau la pornire manuală. În repository, **Settings → Pages → Build and deployment → Source → GitHub Actions**. Lipsa exportului sau o eroare MySQL oprește publicarea și păstrează ultima versiune funcțională.

În repository-urile publice GitHub poate dezactiva programarea după 60 de zile fără activitate. Aceasta se poate reactiva din Actions. [Documentația programărilor GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Adresa pentru repository-ul curent este https://svladut.github.io/dataview/ după o publicare reușită. Toate resursele au căi relative, compatibile cu subdirectorul `/dataview/`.

Documentație: [configurarea GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
