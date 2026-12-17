# Supprime les deux tâches créées par installer_taches.ps1.
$ErrorActionPreference = 'Stop'
foreach ($nom in 'ETL-chargement', 'ETL-rapport') {
    Unregister-ScheduledTask -TaskPath '\SmartCity\' -TaskName $nom -Confirm:$false -ErrorAction SilentlyContinue
}
Get-ScheduledTask -TaskPath '\SmartCity\' -ErrorAction SilentlyContinue
