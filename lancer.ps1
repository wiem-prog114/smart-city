<#
.SYNOPSIS
  Démo Neo-Sousse 2030 en une commande : reconstruit la base smart_city_demo,
  la contrôle, charge des relevés CSV par l'ETL, puis ouvre le tableau de bord.

.DESCRIPTION
  Étapes, avec arrêt à la première erreur :
   1. vérifie que PostgreSQL répond sur localhost:<Port> (psql, rôle postgres) ;
   2. supprime puis recrée la base smart_city_demo (template0, UTF8) ;
   3. charge sql/01 à 04, VACUUM (ANALYZE), 06 et 08 (rôle smartcity_lecture) ;
   4. sauf -SansTests : sql/tests.sql, sql/tests_role.sql, puis pytest de etl/
      et de frontend/. Ces tests passent AVANT l'ETL : ils supposent le parc de
      Q9 intact (40 capteurs, Sousse Nord sans relevé) ;
   4 bis. ajoute l'extension (sql/09, sql/10) et la teste ;
   5. installe deux sondes d'air à Sousse Nord (le parc de Q9 n'en a aucune,
      et l'ETL refuse un PM2.5 venant d'un autre type de capteur) ;
   6. génère etl/entree/releves_nord_demo.csv (PM2.5 des dernières 24 h), lance
      l'ETL (charger puis rapport) et affiche les relevés chargés et rejetés,
      Sousse Nord sur la carte avant et après, et le chemin du rapport HTML ;
   7. sauf -SansApp : tableau de bord sur http://localhost:8501, connecté en
      smartcity_lecture (Ctrl+C pour arrêter).

  Rejouable : chaque lancement repart d'une base neuve.
  Aucun mot de passe ici : libpq les lit dans %APPDATA%\postgresql\pgpass.conf
  (lignes pour postgres et smartcity_lecture). Python : frontend\.venv, qui
  contient aussi les dépendances de l'ETL (etl\requirements.txt).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\lancer.ps1
  powershell -ExecutionPolicy Bypass -File .\lancer.ps1 -Port 5440 -SansTests -SansApp
#>
param(
    [int]$Port = 5433,
    [switch]$SansTests,
    [switch]$SansApp
)
$ErrorActionPreference = 'Stop'
$Racine = $PSScriptRoot
$Base = 'smart_city_demo'
$Admin = 'postgres'
$Lecture = 'smartcity_lecture'
$code = 0

# Variables d'environnement modifiées par le script, restaurées à la fin.
$VariablesTouchees = 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGCLIENTENCODING', 'PGCONNECT_TIMEOUT',
    'ETL_ENTREE', 'ETL_REJETS', 'ETL_RAPPORTS', 'ETL_JOURNAUX', 'ETL_EXIGER_INTEGRATION'
$Sauvegarde = @{}
foreach ($v in $VariablesTouchees) { $Sauvegarde[$v] = [Environment]::GetEnvironmentVariable($v, 'Process') }

function Write-Etape([string]$Texte) { Write-Host "`n=== $Texte" -ForegroundColor Cyan }

function Set-Connexion([string]$Utilisateur, [string]$NomBase) {
    # Les quatre paramètres sont fixés à chaque commande : jamais de valeur héritée.
    $env:PGHOST = 'localhost'; $env:PGPORT = "$Port"
    $env:PGUSER = $Utilisateur; $env:PGDATABASE = $NomBase
}

function Invoke-Natif([string]$Message, [string]$Programme, [string[]]$Arguments) {
    # Les avertissements écrits sur stderr (NOTICE de psql, journal de l'ETL)
    # ne sont pas des erreurs : seul le code de sortie compte.
    $ErrorActionPreference = 'Continue'
    & $Programme @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Message (code de sortie $LASTEXITCODE)" }
}

function Invoke-Psql([string]$Utilisateur, [string]$NomBase, [string[]]$Arguments, [string]$Message) {
    Set-Connexion $Utilisateur $NomBase
    # pager=off : dans un terminal, psql ouvrirait « more » et attendrait une touche.
    Invoke-Natif $Message $Psql (@('-X', '-P', 'pager=off', '-w', '-q', '-v', 'ON_ERROR_STOP=1') + $Arguments)
}

function Get-Valeur([string]$Utilisateur, [string]$NomBase, [string]$Requete) {
    Set-Connexion $Utilisateur $NomBase
    $ErrorActionPreference = 'Continue'
    $sortie = & $Psql -X -P pager=off -w -q -At -v ON_ERROR_STOP=1 -c $Requete
    if ($LASTEXITCODE -ne 0) { throw "Requête refusée : $Requete" }
    return "$sortie".Trim()
}

function Get-NordSurCarte {
    # Lu comme le tableau de bord : rôle en lecture seule, vue du contrat.
    Get-Valeur $Lecture $Base "SELECT count(*) FROM v_carte_pollution WHERE arrondissement = 'Sousse Nord'"
}

Push-Location $Racine
try {
    $env:PGCLIENTENCODING = 'UTF8'
    $env:PGCONNECT_TIMEOUT = '5'

    $Psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
    if (-not $Psql) { $Psql = 'C:\Program Files\PostgreSQL\18\bin\psql.exe' }
    if (-not (Test-Path $Psql)) { throw "psql introuvable : ajouter C:\Program Files\PostgreSQL\18\bin au PATH." }
    $Python = Join-Path $Racine 'frontend\.venv\Scripts\python.exe'
    if (-not (Test-Path $Python)) {
        throw "Venv absent : $Python. Le créer (voir frontend\README.md) : python -m venv frontend\.venv ; pip install -r frontend\requirements.txt"
    }

    Write-Etape "1. Serveur PostgreSQL sur localhost:$Port"
    try {
        $version = Get-Valeur $Admin 'postgres' "SHOW server_version"
    } catch {
        throw ("PostgreSQL ne répond pas sur localhost:$Port en tant que $Admin. Vérifier que le serveur est " +
               "démarré (pg_ctl ... start), le port (-Port) et la ligne localhost:${Port}:*:${Admin}:MOT_DE_PASSE " +
               "dans %APPDATA%\postgresql\pgpass.conf.")
    }
    Write-Host "PostgreSQL $version"

    Write-Etape "2. Base $Base neuve"
    Invoke-Psql $Admin 'postgres' @('-c', "DROP DATABASE IF EXISTS $Base WITH (FORCE)",
        '-c', "CREATE DATABASE $Base TEMPLATE template0 ENCODING 'UTF8'") "Création de $Base impossible"

    Write-Etape "3. Schéma, données de démonstration, vues, index et rôle $Lecture"
    Invoke-Psql $Admin $Base @('-f', 'sql/01_schema.sql', '-f', 'sql/02_constraints.sql', '-f', 'sql/03_data.sql',
        '-f', 'sql/04_views.sql', '-c', 'VACUUM (ANALYZE)', '-f', 'sql/06_indexes.sql',
        '-f', 'sql/08_role_lecture.sql') "Chargement de la base interrompu"
    $nordAvant = Get-NordSurCarte
    Write-Host "Connexion en $Lecture : OK. Sousse Nord sur la carte : $nordAvant capteur(s)."

    if ($SansTests) {
        Write-Etape "4. Tests ignorés (-SansTests)"
    } else {
        Write-Etape "4. Tests SQL (tests.sql, tests_role.sql)"
        Invoke-Psql $Admin $Base @('-f', 'sql/tests.sql') "sql/tests.sql en échec"
        Invoke-Psql $Admin $Base @('-f', 'sql/tests_role.sql') "sql/tests_role.sql en échec"

        Write-Etape "4. pytest etl/ (base jetable propre aux tests, jamais $Base)"
        Set-Connexion $Admin $Base
        $env:ETL_EXIGER_INTEGRATION = '1'
        Push-Location (Join-Path $Racine 'etl')
        try { Invoke-Natif "pytest etl/ en échec" $Python @('-m', 'pytest', '-q') } finally { Pop-Location }

        Write-Etape "4. pytest frontend/ (en $Lecture sur $Base)"
        Set-Connexion $Lecture $Base
        Push-Location (Join-Path $Racine 'frontend')
        try { Invoke-Natif "pytest frontend/ en échec" $Python @('-m', 'pytest', '-q') } finally { Pop-Location }
    }

    Write-Etape "4 bis. Extension : règles avancées et analyses (après les tests, qui supposent la base sans elle)"
    Invoke-Psql $Admin $Base @('-f', 'sql/09_regles_avancees.sql', '-f', 'sql/10_analyses_avancees.sql') "Chargement de l'extension interrompu"
    if (-not $SansTests) {
        Invoke-Psql $Admin $Base @('-f', 'sql/tests_extension.sql') "sql/tests_extension.sql en échec"
    }

    Write-Etape "5. Installation de deux sondes d'air à Sousse Nord"
    # Installées deux jours plus tôt : leurs relevés couvrent les dernières 24 h.
    # Type et propriétaire recopiés d'une sonde d'air existante (site 1 de Médina).
    $sondes = @"
INSERT INTO capteur
SELECT s.uuid_capteur::uuid, modele.type, s.latitude, s.longitude, 'actif', current_date - 2,
       modele.id_proprietaire, 'SNO'
FROM (VALUES ('00000000-0000-4000-8000-000000000041', 35.8590, 10.6045),
             ('00000000-0000-4000-8000-000000000042', 35.8562, 10.6025)) AS s(uuid_capteur, latitude, longitude)
CROSS JOIN (SELECT type, id_proprietaire FROM capteur
            WHERE uuid_capteur = '00000000-0000-4000-8000-000000000001') AS modele
ON CONFLICT (uuid_capteur) DO NOTHING
"@
    Invoke-Psql $Admin $Base @('-c', $sondes) "Installation des sondes de Sousse Nord impossible"
    Write-Host "Sondes ...0041 et ...0042 installées (actives, aucun relevé)."

    Write-Etape "6. Génération du CSV puis ETL (charger, rapport) sur $Base"
    $Etl = Join-Path $Racine 'etl'
    $env:ETL_ENTREE = Join-Path $Etl 'entree'
    $env:ETL_REJETS = Join-Path $Etl 'rejets'
    $env:ETL_RAPPORTS = Join-Path $Etl 'rapports'
    $env:ETL_JOURNAUX = Join-Path $Etl 'journaux'
    $Journal = Join-Path $env:ETL_JOURNAUX 'etl.log'
    $debutJournal = if (Test-Path $Journal) { (Get-Item $Journal).Length } else { 0 }

    Set-Connexion $Admin $Base
    Invoke-Natif "Génération du CSV de démo impossible" $Python @((Join-Path $Etl 'exemples\generer_releves_demo.py'))
    Push-Location $Etl
    try {
        Set-Connexion $Admin $Base
        Invoke-Natif "ETL : chargement en échec (voir $Journal)" $Python @('-m', 'smartcity_etl', 'charger')
        Set-Connexion $Admin $Base
        Invoke-Natif "ETL : rapport en échec (voir $Journal)" $Python @('-m', 'smartcity_etl', 'rapport')
    } finally { Pop-Location }

    # Bilan relu dans la partie du journal écrite par ce lancement.
    $flux = [IO.File]::Open($Journal, 'Open', 'Read', 'ReadWrite')
    try {
        [void]$flux.Seek($debutJournal, 'Begin')
        $nouveau = (New-Object IO.StreamReader($flux, [Text.Encoding]::UTF8)).ReadToEnd()
    } finally { $flux.Dispose() }
    $total = [regex]::Match($nouveau, 'total : (\d+) insérées, (\d+) déjà présentes, (\d+) rejetées')
    $rapport = [regex]::Match($nouveau, 'rapport écrit : (.+?)\r?\n')
    if (-not $total.Success -or -not $rapport.Success) { throw "Bilan de l'ETL introuvable dans $Journal" }
    $nordApres = Get-NordSurCarte

    Write-Etape "Bilan de la démo"
    Write-Host ("Relevés chargés : {0} ; déjà présents : {1} ; rejetés : {2}" -f
        $total.Groups[1].Value, $total.Groups[2].Value, $total.Groups[3].Value)
    Write-Host "Sousse Nord sur la carte : $nordAvant capteur(s) avant l'ETL, $nordApres après."
    Write-Host "Rapport HTML : $($rapport.Groups[1].Value.Trim())"
    if ([int]$total.Groups[3].Value -gt 0) {
        Write-Host "Lignes rejetées : voir $($env:ETL_REJETS)" -ForegroundColor Yellow
    }
    if ([int]$nordApres -eq 0) { throw "Sousse Nord n'apparaît pas sur la carte après l'ETL." }

    if ($SansApp) {
        Write-Etape "7. Tableau de bord non lancé (-SansApp)"
    } else {
        Write-Etape "7. Tableau de bord : http://localhost:8501 (Ctrl+C pour arrêter)"
        Set-Connexion $Lecture $Base
        # Fermer l'application (Ctrl+C) est la fin normale : son code de sortie
        # n'est pas une erreur de la démo, qui est déjà construite.
        $ErrorActionPreference = 'Continue'
        # Valable avant et après le passage de frontend/ de Streamlit à React (branche design).
        $App = Join-Path $Racine 'frontend\app.py'
        if (Select-String -Path $App -Pattern '^\s*import streamlit' -Quiet) {
            # Par précaution : Streamlit peut demander une adresse e-mail au premier lancement.
            & $Python -m streamlit run $App --server.address localhost --server.showEmailPrompt false
        } else {
            & $Python $App
        }
        $ErrorActionPreference = 'Stop'
        Write-Host "Tableau de bord arrêté."
    }
    Write-Host "`nTerminé." -ForegroundColor Green
} catch {
    Write-Host "`nÉCHEC : $($_.Exception.Message)" -ForegroundColor Red
    $code = 1
} finally {
    foreach ($v in $VariablesTouchees) { [Environment]::SetEnvironmentVariable($v, $Sauvegarde[$v], 'Process') }
    Pop-Location
}
if ($code) { exit $code }
