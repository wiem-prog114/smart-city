<#
.SYNOPSIS
  Crée deux tâches planifiées pour l'utilisateur courant, dans \SmartCity\ :
  - ETL-chargement : charge etl\entree\*.csv toutes les heures (à hh:05) ;
  - ETL-rapport    : écrit le rapport qualité de l'air chaque jour à 07:00.
.NOTES
  Les tâches tournent sous votre compte, uniquement quand vous êtes connecté :
  aucun mot de passe n'est enregistré dans Windows. libpq lit le mot de passe
  PostgreSQL dans %APPDATA%\postgresql\pgpass.conf, et la base dans etl\.env.
  Relancer le script remplace les tâches existantes (-Force).
#>
param(
    [string]$HeureRapport = '07:00'
)
$ErrorActionPreference = 'Stop'
$lanceur = Join-Path $PSScriptRoot 'lancer_etl.cmd'
$etl = Split-Path $PSScriptRoot -Parent
$reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 30)

$debut = (Get-Date).Date.AddMinutes(5)
$horaire = New-ScheduledTaskTrigger -Once -At $debut -RepetitionInterval (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskPath '\SmartCity\' -TaskName 'ETL-chargement' -Force `
    -Description 'Neo-Sousse 2030 : chargement des relevés CSV (etl\entree) dans mesure' `
    -Action (New-ScheduledTaskAction -Execute $lanceur -Argument 'charger' -WorkingDirectory $etl) `
    -Trigger $horaire -Settings $reglages | Out-Null

$quotidien = New-ScheduledTaskTrigger -Daily -At $HeureRapport
Register-ScheduledTask -TaskPath '\SmartCity\' -TaskName 'ETL-rapport' -Force `
    -Description 'Neo-Sousse 2030 : rapport HTML qualité de l''air sur 24 h (etl\rapports)' `
    -Action (New-ScheduledTaskAction -Execute $lanceur -Argument 'rapport' -WorkingDirectory $etl) `
    -Trigger $quotidien -Settings $reglages | Out-Null

Get-ScheduledTask -TaskPath '\SmartCity\' | Format-Table TaskName, State -AutoSize
