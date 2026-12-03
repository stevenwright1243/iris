# PSScriptAnalyzer's settings for the PowerShell under tools/ (run by
# .github/workflows/check-pc.yml, and by hand:
#   Invoke-ScriptAnalyzer -Path tools -Recurse -Settings tools/PSScriptAnalyzerSettings.psd1
@{
    # ParseError too: a script that can't even be read (left out, the check
    # passed one that couldn't run, 2026-12-03).
    Severity     = @('ParseError', 'Error', 'Warning')
    ExcludeRules = @(
        # Asks every Start-/Stop-/Set- function to support -WhatIf: for
        # published modules, not these one-file scripts.
        'PSUseShouldProcessForStateChangingFunctions'
    )
}
