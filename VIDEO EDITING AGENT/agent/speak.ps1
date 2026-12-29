param([string]$TextFile, [string]$Out, [string]$Voice, [int]$Rate = 0)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
if (-not $TextFile) { $s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object { "$($_.VoiceInfo.Name) ($($_.VoiceInfo.Culture), $($_.VoiceInfo.Gender))" }; exit }
if ($Voice) { $s.SelectVoice($Voice) }
$s.Rate = $Rate
$s.SetOutputToWaveFile($Out, (New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(44100, 'Sixteen', 'Mono')))
$s.Speak([IO.File]::ReadAllText($TextFile, [Text.Encoding]::UTF8))
$s.Dispose()
