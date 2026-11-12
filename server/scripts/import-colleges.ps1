<#
  Imports the VidyaVision college workbook into the local knowledge base.

  Every worksheet that starts with CollegeName (row 1) or uses the known
  17-column profile layout (no header row) is imported into
  knowledge-base/college-profiles.json.

  A sheet with Institute / PG Program headers is treated as the GATE predictor
  and written to knowledge-base/predictors-gate.json, exactly as before.

  Usage:
    powershell -File server/scripts/import-colleges.ps1 -SourcePath "<xlsx>"
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$SourcePath,
  [string]$ProfilesOutputPath = "",
  [string]$GateOutputPath = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if (-not $ProfilesOutputPath) { $ProfilesOutputPath = Join-Path $PSScriptRoot "..\knowledge-base\college-profiles.json" }
if (-not $GateOutputPath) { $GateOutputPath = Join-Path $PSScriptRoot "..\knowledge-base\predictors-gate.json" }

if (-not (Test-Path -LiteralPath $SourcePath)) { throw "Spreadsheet not found: $SourcePath" }

# Sheet2 and Sheet4 in the 2026-10-23 workbook have no header row. These are
# their columns, in order, matching Sheet1.
$PROFILE_COLUMNS = @(
  "CollegeName", "StateName", "DistrictName", "Estd", "CollegeTypeName",
  "CoEdStatusName", "MinorityStatusName", "RecognitionNames",
  "ScholarshipsInfo", "PlacementsInfo", "FullPublicURL", "CourseNames",
  "SpecializationName", "CourseDuration", "CourseFee", "Eligibility",
  "AdmissionProcedure"
)

function Get-PlainText([object]$value, [int]$maxLength = 500) {
  if ($null -eq $value) { return "" }
  $text = [System.Net.WebUtility]::HtmlDecode([string]$value)
  $text = [regex]::Replace($text, "<[^>]+>", " ")
  $text = [regex]::Replace($text, "\s+", " ").Trim()
  if (-not $text -or $text.ToLowerInvariant() -eq "null" -or $text.ToLowerInvariant() -eq "none") { return "" }
  if ($text.Length -gt $maxLength) { return $text.Substring(0, $maxLength).TrimEnd() + "..." }
  return $text
}

function Get-List([object]$value) {
  if ($null -eq $value) { return @() }
  return @(([string]$value).Split(",") | ForEach-Object { $_.Trim() } |
    Where-Object { $_ -and $_ -ne "NULL" -and $_.ToLowerInvariant() -ne "none" })
}

function Replace-Placeholders([string]$text, [string]$name, [string]$district, [string]$state) {
  $text = $text.Replace("[COLLEGENAME]", $name).Replace("[CityName]", $district).Replace("[STATE]", $state).Replace("[CourseCategoryName]", "")
  # Remaining tokens such as [MinorityStatusName] or [AffilUniv] have no value
  # in the workbook and must not reach the chatbot.
  return [regex]::Replace($text, "\[[A-Za-z][A-Za-z0-9]*\]", "").Trim()
}

function Get-UrlSlug([string]$url) {
  $slug = ($url.TrimEnd("/") -split "/")[-1].ToLowerInvariant() -replace "[^a-z0-9-]", ""
  return $slug.Trim("-")
}

function Get-Id([string]$name) {
  $id = $name.ToLowerInvariant() -replace "[^a-z0-9]+", "-"
  return $id.Trim("-")
}

function Get-Cell([object]$sheet, [hashtable]$headers, [int]$row, [string[]]$names) {
  foreach ($name in $names) {
    if ($headers.ContainsKey($name)) {
      $value = $sheet.Cells.Item($row, $headers[$name]).Value2
      if ($null -eq $value) { return "" }
      return ([string]$value).Trim()
    }
  }
  return ""
}

function Get-HeaderMap([object]$sheet, [string[]]$fallbackColumns) {
  $map = @{}
  $columns = $sheet.UsedRange.Columns.Count
  for ($column = 1; $column -le $columns; $column++) {
    $header = ([string]$sheet.Cells.Item(1, $column).Text).Trim()
    if ($header) { $map[$header] = $column }
  }
  if ($map.ContainsKey("CollegeName")) { return @{ Headers = $map; StartRow = 2 } }

  # No header row: use the known column order.
  $fixed = @{}
  for ($i = 0; $i -lt $fallbackColumns.Count; $i++) { $fixed[$fallbackColumns[$i]] = $i + 1 }
  return @{ Headers = $fixed; StartRow = 1 }
}

function Write-JsonFile([string]$path, [object]$data) {
  $json = $data | ConvertTo-Json -Depth 6
  [System.IO.File]::WriteAllText($path, $json + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
}

$colleges = [ordered]@{}
$usedIds = New-Object System.Collections.Generic.HashSet[string]
$sheetCounts = [ordered]@{}
$missingNames = 0
$invalidUrls = 0
$gateRows = New-Object System.Collections.Generic.List[object]
$gateSeen = New-Object System.Collections.Generic.HashSet[string]
$sawGateSheet = $false

$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false
$workbook = $null

try {
  $workbook = $excel.Workbooks.Open((Resolve-Path -LiteralPath $SourcePath), $null, $true)

  for ($sheetIndex = 1; $sheetIndex -le $workbook.Worksheets.Count; $sheetIndex++) {
    $sheet = $workbook.Worksheets.Item($sheetIndex)
    $sheetName = [string]$sheet.Name
    $headerInfo = Get-HeaderMap $sheet $PROFILE_COLUMNS
    $headers = $headerInfo.Headers
    $startRow = $headerInfo.StartRow

    # ---- GATE predictor sheet (only if it has the old predictor headers) ----
    if ($headers.ContainsKey("Institute") -and $headers.ContainsKey("PG Program")) {
      $sawGateSheet = $true
      for ($row = 2; $row -le $sheet.UsedRange.Rows.Count; $row++) {
        $institute = Get-Cell $sheet $headers $row @("Institute")
        if (-not $institute) { continue }
        $program = Get-Cell $sheet $headers $row @("PG Program")
        $group = Get-Cell $sheet $headers $row @("Group")
        $category = Get-Cell $sheet $headers $row @("Category")
        $round = Get-Cell $sheet $headers $row @("Round")
        $min = 0; $max = 0
        [void][int]::TryParse((Get-Cell $sheet $headers $row @("Min GATE Score")), [ref]$min)
        [void][int]::TryParse((Get-Cell $sheet $headers $row @("Max GATE Score")), [ref]$max)
        $key = "$institute|$program|$group|$category|$round|$min|$max"
        if (-not $gateSeen.Add($key)) { continue }
        $gateRows.Add([ordered]@{
          institute = $institute
          program   = $program
          group     = $group
          category  = $category
          round     = $round
          minScore  = $min
          maxScore  = $max
        })
      }
      continue
    }

    $count = 0
    $rowCount = $sheet.UsedRange.Rows.Count
    for ($row = $startRow; $row -le $rowCount; $row++) {
      $name = Get-Cell $sheet $headers $row @("CollegeName")
      if (-not $name) { $missingNames++; continue }

      $url = Get-Cell $sheet $headers $row @("FullPublicURL")
      if (-not $url.StartsWith("https://www.vidyavision.com/college/")) { $invalidUrls++; continue }

      $state = Get-Cell $sheet $headers $row @("StateName")
      $district = Get-Cell $sheet $headers $row @("DistrictName")

      $id = Get-UrlSlug $url
      if (-not $id) { $id = Get-Id $name }
      if (-not $id) { continue }
      if (-not $usedIds.Add($id)) {
        $districtSlug = Get-Id $district
        $base = if ($districtSlug) { "$id-$districtSlug" } else { $id }
        $id = $base
        $n = 2
        while (-not $usedIds.Add($id)) { $id = "$base-$n"; $n++ }
      }

      $established = 0
      [void][int]::TryParse((Get-Cell $sheet $headers $row @("Estd")), [ref]$established)

      $scholarships = Replace-Placeholders (Get-PlainText (Get-Cell $sheet $headers $row @("ScholarshipsInfo")) 500) $name $district $state
      $placements = Replace-Placeholders (Get-PlainText (Get-Cell $sheet $headers $row @("PlacementsInfo")) 500) $name $district $state
      $eligibility = Replace-Placeholders (Get-PlainText (Get-Cell $sheet $headers $row @("Eligibility")) 800) $name $district $state
      $admission = Replace-Placeholders (Get-PlainText (Get-Cell $sheet $headers $row @("AdmissionProcedure")) 800) $name $district $state

      $colleges[$id] = [ordered]@{
        id                    = $id
        name                  = $name
        location              = @($district, $state | Where-Object { $_ }) -join ", "
        established           = if ($established -gt 0) { $established } else { $null }
        type                  = (Get-Cell $sheet $headers $row @("CollegeTypeName"))
        coEdStatus            = (Get-Cell $sheet $headers $row @("CoEdStatusName"))
        minorityStatus        = (Get-Cell $sheet $headers $row @("MinorityStatusName"))
        recognition           = @(Get-List (Get-Cell $sheet $headers $row @("RecognitionNames")))
        courses               = @(Get-List (Get-Cell $sheet $headers $row @("CourseNames")))
        specializations       = @(Get-List (Get-Cell $sheet $headers $row @("SpecializationName", "SpecializationNames")))
        scholarshipsSummary   = $scholarships
        placementsSummary     = $placements
        eligibility           = $eligibility
        admissionProcedure    = $admission
        vidyavisionProfileUrl = $url
      }
      $count++
    }
    $sheetCounts[$sheetName] = $count
  }
}
finally {
  if ($workbook) { $workbook.Close($false) }
  if ($excel) { $excel.Quit(); [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
}

$sorted = @($colleges.Values | Sort-Object name)
Write-JsonFile $ProfilesOutputPath $sorted

if ($sawGateSheet) {
  Write-JsonFile $GateOutputPath $gateRows.ToArray()
  Write-Output "GATE predictor: wrote $($gateRows.Count) rows -> $GateOutputPath"
} else {
  Write-Output "GATE predictor: no predictor sheet in this workbook; $GateOutputPath left unchanged"
}

$duplicateIds = ($colleges.Count - @($colleges.Keys | Sort-Object -Unique).Count)

Write-Output "College profiles: wrote $($sorted.Count) rows -> $ProfilesOutputPath"
foreach ($entry in $sheetCounts.GetEnumerator()) {
  Write-Output "  $($entry.Key): $($entry.Value) rows"
}
Write-Output "  missing names: $missingNames"
Write-Output "  invalid URLs: $invalidUrls"
Write-Output "  duplicate IDs: $duplicateIds"

if ($missingNames -gt 0) { throw "Import self-check failed: $missingNames rows with no college name" }
if ($invalidUrls -gt 0) { throw "Import self-check failed: $invalidUrls rows with an invalid profile URL" }
if ($duplicateIds -gt 0) { throw "Import self-check failed: $duplicateIds duplicate IDs" }
if ($sorted.Count -eq 0) { throw "Import self-check failed: no colleges imported" }
Write-Output "Import self-check passed."
