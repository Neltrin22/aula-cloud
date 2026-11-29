# Cómo se configuró y se ejecutó el despliegue

Esta sección sirve para el documento técnico y para la sustentación: qué archivos del repositorio demuestran la configuración, qué artefactos demuestran la ejecución y cómo regenerarlos.

---

## 1. La configuración: qué mostrar en el código

| Archivo | Qué demuestra | Qué señalar |
|---|---|---|
| `infra/template.yaml` | Toda la infraestructura declarada como código | `Transform`, `Parameters`, `Conditions`, `Globals`, `Resources`, `Outputs` |
| `infra/parametros.json` | Los valores concretos con los que se desplegó | `MiIpCidr`, `NombreLlave`, `TipoInstancia` |
| `infra/packaged.yaml` | Que el código de la Lambda se empaquetó y subió a S3 | La línea `CodeUri: s3://cfn-artefactos-...` |
| `frontend/js/config.js` | La integración real con la API desplegada | La `API_URL` con el ID de tu API |
| `scripts/evidencias-despliegue.ps1` | Cómo se captura la evidencia de forma reproducible | Los pasos de solo lectura |

### Puntos concretos de `template.yaml` que vale la pena mostrar

1. **`Transform: AWS::Serverless-2016-10-31`** — CloudFormation interpreta `AWS::Serverless::Function` y `AWS::Serverless::HttpApi`.
2. **`Parameters` y `Conditions`** — el despliegue es parametrizable: `MiIpCidr` vacío deja el puerto 22 cerrado (`TieneSsh`); `NombreLlave` vacío omite el key pair (`TieneLlave`).
3. **`Globals`** — runtime, arquitectura arm64, timeout y memoria se definen una vez.
4. **`FuncionApi`** — `CodeUri`, `Environment` (`TABLA`, `ORIGEN`), `Policies` (cuatro acciones de DynamoDB) y `Events` (`ANY /{proxy+}`).
5. **`Outputs`** — `ApiUrl`, `BucketFrontend`, `DistribucionId`, `UrlSitio`, `IpInstancia`. Son el contrato entre la infraestructura y el frontend.

> En el documento, cita el bloque, no el número de línea: los números cambian si editas el archivo.

---

## 2. La ejecución: qué mostrar

### 2.1 Los comandos

El despliegue completo fueron tres comandos (Fase 3 de `PASO_A_PASO.md`):

```powershell
aws cloudformation package --template-file infra\template.yaml `
  --s3-bucket $ARTEFACTOS --output-template-file infra\packaged.yaml --region us-east-1

aws cloudformation deploy --template-file infra\packaged.yaml `
  --stack-name aula-cloud --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND `
  --region us-east-1 --parameter-overrides file://infra/parametros.json
```

Y la publicación del frontend:

```powershell
aws s3 sync frontend\ "s3://$BUCKET" --delete
aws cloudfront create-invalidation --distribution-id $DIST --paths "/*"
```

### 2.2 La evidencia automática

Ejecuta, desde la raíz del proyecto:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\evidencias-despliegue.ps1
```

Genera `docs\evidencias\despliegue\` con:

| Archivo | Qué prueba |
|---|---|
| `00-identidad.json` | En qué cuenta y con qué usuario se ejecutó |
| `01-stack.json` | Estado, parámetros y salidas de la pila |
| `02-outputs.txt` | Salidas en tabla legible |
| `03-recursos.json` / `.txt` | Los recursos creados y su ID físico |
| `04-eventos.txt` | Línea de tiempo de la creación |
| `05-plantilla-desplegada.json` | Plantilla tal como quedó registrada en AWS |
| `06-frontend-s3.txt` | Objetos publicados en el bucket |
| `07-cloudfront.json` | Distribución y origen |
| `08-invalidaciones.json` | Invalidaciones de caché |
| `09-api.txt` | Respuesta de la API (`401` sin token = correcto) |
| `10-parametros.json` | Valores usados |
| `11-huella-plantilla.txt` | SHA256 de la plantilla |
| `RESUMEN.md` | Todo lo anterior en una página |

El script **solo lee** (`describe`, `list`, `get`); no crea ni modifica nada.

### 2.3 Las capturas de consola que complementan

Guárdalas en `docs\evidencias\`:

1. CloudFormation → pila `aula-cloud` → pestaña **Overview** con `CREATE_COMPLETE`.
2. Pestaña **Outputs** con `ApiUrl` y `UrlSitio`.
3. Pestaña **Resources** con los 16 recursos.
4. Pestaña **Events** con la secuencia de creación.
5. S3 → bucket del frontend → objetos (`index.html`, `styles.css`, `js/...`).
6. CloudFront → distribución → origen con OAC.
7. Lambda → configuración (Python 3.12, arm64, 512 MB, 15 s).

---

## 3. Cómo redactarlo en el documento

Un párrafo modelo:

> La infraestructura se declaró en una plantilla de CloudFormation con transformación SAM (`infra/template.yaml`), parametrizada mediante `infra/parametros.json`. El despliegue se ejecutó con `aws cloudformation package` —que empaquetó el código de la Lambda y lo subió a S3— y `aws cloudformation deploy`, que creó los 16 recursos en la región `us-east-1` bajo la pila `aula-cloud`, en estado `CREATE_COMPLETE`. Las salidas de la pila (`ApiUrl`, `BucketFrontend`, `DistribucionId`) se usaron para configurar el frontend y publicarlo. La evidencia se capturó con `scripts/evidencias-despliegue.ps1`, que registra identidad, estado de la pila, recursos, eventos, plantilla desplegada y una prueba de la API (respuesta 401 sin token).

Acompáñalo con:

- Tabla de salidas (`ApiUrl`, `UrlSitio`, `IpInstancia`).
- Figura 1: pila en `CREATE_COMPLETE`.
- Figura 2: pestaña Outputs.
- Figura 3: `RESUMEN.md` generado.

---

## 4. Verificación en tres comandos

Si te preguntan en la sustentación "¿cómo sé que está desplegado?", estos tres responden:

```powershell
aws cloudformation describe-stacks --stack-name aula-cloud --region us-east-1 `
  --query "Stacks[0].[StackStatus,Outputs]" --output json

aws cloudformation list-stack-resources --stack-name aula-cloud --region us-east-1 `
  --query "StackResourceSummaries[].[ResourceType,PhysicalResourceId]" --output table

aws s3 ls "s3://<BucketFrontend>" --recursive
```

Y la prueba funcional: abrir `UrlSitio`, registrarse y crear un curso.

---

## 5. Qué NO conviene mostrar

- **Access keys, secretos o `aws configure` con credenciales visibles.** Si aparece en una captura, recórtala.
- `infra/packaged.yaml` como si fuera la fuente: es un artefacto generado. La fuente es `template.yaml`.
- Capturas de la cuenta anterior (la suspendida): confunden y muestran la deuda.

---

## 6. Si quieres reforzar la evidencia

- `git log --oneline --stat` muestra la evolución del repositorio (si inicializaste git).
- `aws cloudformation get-template` ya está en `05-plantilla-desplegada.json`: prueba que lo desplegado coincide con lo que está en el repo.
- Comparar el SHA256 de `11-huella-plantilla.txt` con `Get-FileHash infra\template.yaml`: demuestra que la plantilla no cambió después del despliegue.
