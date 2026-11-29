<#
.SYNOPSIS
  Empaqueta y despliega la pila CloudFormation de Aula Cloud, actualiza frontend/js/config.js,
  sincroniza el bucket S3 e invalida la caché de CloudFront en un solo paso.
#>
param(
  [string]$StackName = "aula-cloud",
  [string]$Region = "us-east-1"
)

$ErrorActionPreference = "Stop"

Write-Host "==> Verificando identidad en AWS..." -ForegroundColor Cyan
$Cuenta = (aws sts get-caller-identity --query Account --output text).Trim()
if (-not $Cuenta) {
  throw "No se pudo obtener la cuenta de AWS. Ejecuta 'aws configure' primero."
}
Write-Host "    Cuenta activa: $Cuenta ($Region)" -ForegroundColor Green

if (-not (Test-Path "infra\parametros.json")) {
  Copy-Item "infra\parametros.example.json" "infra\parametros.json"
  Write-Host "    Se creó infra\parametros.json a partir de parametros.example.json" -ForegroundColor Yellow
}

$BucketArtefactos = "cfn-artefactos-$Cuenta-$Region"
Write-Host "==> Asegurando bucket de artefactos ($BucketArtefactos)..." -ForegroundColor Cyan
aws s3api head-bucket --bucket $BucketArtefactos 2>$null
if ($LASTEXITCODE -ne 0) {
  aws s3 mb "s3://$BucketArtefactos" --region $Region | Out-Null
}

Write-Host "==> Empaquetando plantilla SAM / CloudFormation..." -ForegroundColor Cyan
aws cloudformation package `
  --template-file infra\template.yaml `
  --s3-bucket $BucketArtefactos `
  --output-template-file infra\packaged.yaml `
  --region $Region
if ($LASTEXITCODE -ne 0) { throw "Falló 'aws cloudformation package'." }

$ParametrosRaw = Get-Content "infra\parametros.json" -Raw | ConvertFrom-Json
$Overrides = @()
if ($ParametrosRaw.Parameters) {
  $ParametrosRaw = $ParametrosRaw.Parameters
}
foreach ($prop in $ParametrosRaw.PSObject.Properties) {
  if ($null -ne $prop.Value -and "$($prop.Value)" -ne "") {
    $Overrides += "$($prop.Name)=$($prop.Value)"
  }
}

Write-Host "==> Desplegando pila '$StackName'..." -ForegroundColor Cyan
if ($Overrides.Count -gt 0) {
  aws cloudformation deploy `
    --template-file infra\packaged.yaml `
    --stack-name $StackName `
    --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND `
    --region $Region `
    --parameter-overrides $Overrides
} else {
  aws cloudformation deploy `
    --template-file infra\packaged.yaml `
    --stack-name $StackName `
    --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND `
    --region $Region
}
if ($LASTEXITCODE -ne 0) { throw "Falló 'aws cloudformation deploy'." }

Write-Host "==> Leyendo salidas de la pila..." -ForegroundColor Cyan
$ApiUrl = (aws cloudformation describe-stacks --stack-name $StackName --region $Region --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text).Trim()
$BucketFrontend = (aws cloudformation describe-stacks --stack-name $StackName --region $Region --query "Stacks[0].Outputs[?OutputKey=='BucketFrontend'].OutputValue" --output text).Trim()
$DistribucionId = (aws cloudformation describe-stacks --stack-name $StackName --region $Region --query "Stacks[0].Outputs[?OutputKey=='DistribucionId'].OutputValue" --output text).Trim()
$UrlSitio = (aws cloudformation describe-stacks --stack-name $StackName --region $Region --query "Stacks[0].Outputs[?OutputKey=='UrlSitio'].OutputValue" --output text).Trim()

$ConfigJs = @"
/**
 * URL de la API.
 * Generado automáticamente desde el output "ApiUrl" de CloudFormation.
 */
window.APP_CONFIG = {
  API_URL: "$ApiUrl"
};
"@
Set-Content -Path "frontend\js\config.js" -Value $ConfigJs -Encoding UTF8

Write-Host "==> Publicando frontend en s3://$BucketFrontend ..." -ForegroundColor Cyan
aws s3 sync frontend\ "s3://$BucketFrontend" --delete --region $Region

Write-Host "==> Creando invalidación en CloudFront ($DistribucionId)..." -ForegroundColor Cyan
aws cloudfront create-invalidation --distribution-id $DistribucionId --paths "/*" | Out-Null

Write-Host "`nDespliegue completado con éxito:" -ForegroundColor Green
Write-Host "  Sitio Web : $UrlSitio"
Write-Host "  API URL   : $ApiUrl"
