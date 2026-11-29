# VictoryCup — Ediția de iarnă

Site static pentru înscrierile competiției de karate, compatibil cu GitHub Pages. Fără framework sau dependențe JavaScript.

- Numărul sportivilor unici și al categoriilor cu minimum un sportiv.
- Toate categoriile, inclusiv cele goale. Click pe categorie pentru înscrieri.
- Nume, club, vârstă, greutate, grad și sex, acolo unde există date; echipele includ componența.
- Căutare după categorie, sportiv sau club și filtrare după categoriile populate.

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

GitHub Pages servește fișiere statice. Site-ul afișează **ultimul export**, cu data și ora actualizării, fără o conexiune MySQL în browser. Nu se actualizează automat la modificarea bazei.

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
python scripts/export_data.py
npm run check
```

Scriptul citește într-o tranzacție read-only, verifică certificatul prin CA-ul furnizat (modul MySQL `VERIFY_CA`) și înlocuiește atomic `public/data/registrations.json`. Nu modifică baza de date. CA-ul CloudClusters nu include hostname-ul public, de aceea verificarea se face prin CA. Parola, `.env`, certificatele și driverul local sunt ignorate de Git.

Pentru actualizare, rulează din nou exportul și publică modificarea JSON pe `main`. Datele personale incluse în acest fișier vor fi publice împreună cu site-ul.

## GitHub Pages

Workflow-ul `.github/workflows/pages.yml` verifică aplicația și publică **doar `public/`** la fiecare push pe `main`. În repository, **Settings → Pages → Build and deployment → Source → GitHub Actions**. Se poate porni și manual din Actions.

Adresa pentru repository-ul curent este https://svladut.github.io/dataview/ după o publicare reușită. Toate resursele au căi relative, compatibile cu subdirectorul `/dataview/`.

Documentație: [configurarea GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
