# Converts report/OS07_Final_Report.docx to PDF with Microsoft Word (Windows).
#   powershell -ExecutionPolicy Bypass -File report/export_pdf.ps1
$docx = Join-Path $PSScriptRoot "OS07_Final_Report.docx"
$pdf  = Join-Path $PSScriptRoot "OS07_Final_Report.pdf"
$word = New-Object -ComObject Word.Application
$word.Visible = $false
try {
    $doc = $word.Documents.Open($docx, $false, $true)
    $doc.Repaginate()
    $doc.ExportAsFixedFormat([string]$pdf, 17)    # 17 = wdExportFormatPDF
    $doc.Close([ref]0)
    Write-Output "wrote $pdf"
} finally {
    $word.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
