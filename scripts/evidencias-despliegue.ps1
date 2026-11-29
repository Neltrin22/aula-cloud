# Genera evidencia verificable del despliegue de Aula Cloud.
#
# Uso (desde la raíz del proyecto):
#   powershell -ExecutionPolicy Bypass -File scripts\evidencias-despliegue.ps1
#
# Solo ejecuta operaciones de LECTURA contra AWS (describe/list/get).
# No crea, modifica ni elimina recursos.

param(
    [string]$StackName = "aula-cloud",
    [string]$Region = "us-east-1",
    [string]$Destino = "docs\evidencias\despliegue"
)

$ErrorActionPreference = "Continue"
$carpeta = Join-Path (Get-Location) $Destino
New-Item -ItemType Directory -Force -Path $carpeta | Out-Null

Write-Host ""
Write-Host "Generando evidencia en: $carpeta"
Write-Host ""

function Guardar([string]$nombre, $contenido) {
    $ruta = Join-Path $carpeta $nombre
    $contenido | Out-File -FilePath $ruta -Encoding utf8
    Write-Host "  [ok] $nombre"
}

# ------------------------------------------------------------------
# 0. Identidad de la cuenta
# ------------------------------------------------------------------
Write-Host "0. Identidad"
$identidadJson = aws sts get-caller-identity --output json 2>$null
if (-not $identidadJson) {
    Write-Host "  [error] No hay credenciales válidas. Ejecuta aws configure."
    exit 1
}
Guardar "00-identidad.json" $identidadJson
$identidad = $identidadJson | ConvertFrom-Json
$cuenta = $identidad.Account

# ------------------------------------------------------------------
# 1. Pila: estado, parámetros y salidas
# ------------------------------------------------------------------
Write-Host "1. Pila de CloudFormation"
$pilaJson = aws cloudformation describe-stacks --stack-name $StackName --region $Region --output json 2>$null
if (-not $pilaJson) {
    Write-Host "  [error] No existe la pila '$StackName' en $Region."
    exit 1
}
Guardar "01-stack.json" $pilaJson

$pila = ($pilaJson | ConvertFrom-Json).Stacks[0]
$salidas = $pila.Outputs

Guardar "02-outputs.txt" (aws cloudformation describe-stacks --stack-name $StackName --region $Region --query "Stacks[0].Outputs" --output table)

function Salida([string]$clave) {
    $item = $salidas | Where-Object { $_.OutputKey -eq $clave }
    if ($item) { return $item.OutputValue }
    return ""
}

# ------------------------------------------------------------------
# 2. Recursos creados
# ------------------------------------------------------------------
Write-Host "2. Recursos"
$recursosJson = aws cloudformation list-stack-resources --stack-name $StackName --region $Region --output json
Guardar "03-recursos.json" $recursosJson
Guardar "03-recursos.txt" (aws cloudformation list-stack-resources --stack-name $StackName --region $Region --query "StackResourceSummaries[].[LogicalResourceId,ResourceType,PhysicalResourceId,ResourceStatus]" --output table)
$recursos = ($recursosJson | ConvertFrom-Json).StackResourceSummaries
$totalRecursos = ($recursos | Measure-Object).Count

# ------------------------------------------------------------------
# 3. Eventos (creación y errores)
# ------------------------------------------------------------------
Write-Host "3. Eventos"
Guardar "04-eventos.txt" (aws cloudformation describe-stack-events --stack-name $StackName --region $Region --query "StackEvents[].[Timestamp,LogicalResourceId,ResourceStatus]" --output table)

# ------------------------------------------------------------------
# 4. Plantilla realmente desplegada
# ------------------------------------------------------------------
Write-Host "4. Plantilla desplegada"
$plantillaJson = aws cloudformation get-template --stack-name $StackName --region $Region --output json
Guardar "05-plantilla-desplegada.json" $plantillaJson

# ------------------------------------------------------------------
# 5. Frontend publicado en S3
# ------------------------------------------------------------------
Write-Host "5. Frontend en S3"
$bucket = Salida "BucketFrontend"
if ($bucket) {
    Guardar "06-frontend-s3.txt" (aws s3 ls "s3://$bucket" --recursive)
} else {
    Guardar "06-frontend-s3.txt" "No se encontró el output BucketFrontend."
}

# ------------------------------------------------------------------
# 6. CloudFront: distribución e invalidaciones
# ------------------------------------------------------------------
Write-Host "6. CloudFront"
$distribucion = Salida "DistribucionId"
if ($distribucion) {
    Guardar "07-cloudfront.json" (aws cloudfront get-distribution --id $distribucion --output json)
    Guardar "08-invalidaciones.json" (aws cloudfront list-invalidations --distribution-id $distribucion --output json)
} else {
    Guardar "07-cloudfront.json" "No se encontró el output DistribucionId."
}

# ------------------------------------------------------------------
# 7. Prueba de la API (401 esperado sin token)
# ------------------------------------------------------------------
Write-Host "7. Prueba de la API"
$api = Salida "ApiUrl"
$resultadoApi = "No configurada"
if ($api) {
    try {
        $respuesta = Invoke-WebRequest -Uri "$api/auth/me" -UseBasicParsing -ErrorAction Stop
        $resultadoApi = "HTTP " + $respuesta.StatusCode + " (inesperado: debería ser 401)"
    } catch {
        $codigo = $_.Exception.Response.StatusCode.value__
        $resultadoApi = "HTTP " + $codigo + " (esperado 401 sin token)"
    }
}
Guardar "09-api.txt" ("URL: " + $api + "`r`nResultado: " + $resultadoApi)

# ------------------------------------------------------------------
# 8. Parámetros usados y huella de la plantilla
# ------------------------------------------------------------------
Write-Host "8. Parámetros y huella"
if (Test-Path "infra\parametros.json") {
    Guardar "10-parametros.json" (Get-Content "infra\parametros.json" -Raw)
}
if (Test-Path "infra\template.yaml") {
    $hash = (Get-FileHash "infra\template.yaml" -Algorithm SHA256).Hash
    $lineas = (Get-Content "infra\template.yaml").Count
    Guardar "11-huella-plantilla.txt" ("SHA256: " + $hash + "`r`nLíneas: " + $lineas)
}

# ------------------------------------------------------------------
# 9. Resumen legible
# ------------------------------------------------------------------
Write-Host "9. Resumen"
$lineasResumen = @()
$lineasResumen += "# Evidencia de despliegue — Aula Cloud"
$lineasResumen += ""
$lineasResumen += "- **Fecha de captura:** " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
$lineasResumen += "- **Cuenta:** " + $cuenta
$lineasResumen += "- **Región:** " + $Region
$lineasResumen += "- **Pila:** " + $StackName
$lineasResumen += "- **Estado:** " + $pila.StackStatus
$lineasResumen += "- **Creada:** " + $pila.CreationTime
$lineasResumen += "- **Última actualización:** " + $pila.LastUpdatedTime
$lineasResumen += "- **Recursos:** " + $totalRecursos
$lineasResumen += "- **Prueba de API:** " + $resultadoApi
$lineasResumen += ""
$lineasResumen += "## Salidas"
$lineasResumen += ""
$lineasResumen += "| Output | Valor |"
$lineasResumen += "|---|---|"
foreach ($salida in $salidas) {
    $lineasResumen += "| " + $salida.OutputKey + " | " + $salida.OutputValue + " |"
}
$lineasResumen += ""
$lineasResumen += "## Archivos"
$lineasResumen += ""
$lineasResumen += "- 00-identidad.json: cuenta y usuario que ejecutó"
$lineasResumen += "- 01-stack.json: estado, parámetros y salidas completas"
$lineasResumen += "- 02-outputs.txt: salidas en tabla"
$lineasResumen += "- 03-recursos.json / .txt: los recursos creados y su ID físico"
$lineasResumen += "- 04-eventos.txt: línea de tiempo de la creación"
$lineasResumen += "- 05-plantilla-desplegada.json: plantilla tal como quedó en AWS"
$lineasResumen += "- 06-frontend-s3.txt: objetos publicados"
$lineasResumen += "- 07-cloudfront.json: distribución y origen"
$lineasResumen += "- 08-invalidaciones.json: invalidaciones de caché"
$lineasResumen += "- 09-api.txt: prueba de respuesta de la API"
$lineasResumen += "- 10-parametros.json: valores usados en el despliegue"
$lineasResumen += "- 11-huella-plantilla.txt: SHA256 de la plantilla"

Guardar "RESUMEN.md" ($lineasResumen -join "`r`n")

Write-Host ""
Write-Host "Listo. Evidencia en: $carpeta"
Write-Host "Abre RESUMEN.md y toma las capturas de consola que faltan."
