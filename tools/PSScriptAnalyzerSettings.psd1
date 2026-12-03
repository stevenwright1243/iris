# PSScriptAnalyzer's settings for the PowerShell under tools/ (run by
# .github/workflows/check-pc.yml, and by hand:
#   Invoke-ScriptAnalyzer -Path tools -Recurse -Settings tools/PSScriptAnalyzerSettings.psd1
@{
    Severity     = @('Error', 'Warning')
    ExcludeRules = @(
        # Asks every Start-/Stop-/Set- function to support -WhatIf: for
        # published modules, not these one-file scripts.
        'PSUseShouldProcessForStateChangingFunctions'
    )
}
