# Guía de construcción manual (PrismaEdu) + validación cruzada con IaC

Objetivo: construir la plataforma **clic por clic** en la consola bajo el nombre **PrismaEdu** y, en paralelo, desplegar la misma arquitectura con CloudFormation (pila `aula-cloud`) para comprobar que ambas quedan equivalentes.

> **Regla de oro:** todo lo manual usa el prefijo **PrismaEdu** (o `prismaedu` en S3, que exige minúsculas). La pila de CloudFormation usa los nombres fijos de la plantilla. Sin esta separación, el despliegue de la pila falla porque la tabla, el bucket y la función ya existen.

| Recurso | Manual (PrismaEdu) | Pila (CloudFormation) |
|---|---|---|
| Tabla DynamoDB | `PrismaEdu` | `plataforma` |
| Bucket frontend | `prismaedu-frontend-<cuenta>-us-east-1` | `aula-cloud-<cuenta>-us-east-1` |
| Rol IAM | `PrismaEdu-api-role` | creado por la pila |
| Lambda | `PrismaEdu-api` | `aula-cloud-api` |
| API Gateway | `PrismaEdu-api` | `aula-cloud-api` |
| OAC | `PrismaEdu-oac` | `oac-aula-cloud` |
| VPC | `PrismaEdu-vpc` (10.1.0.0/16) | 10.0.0.0/16 |
| EC2 | `PrismaEdu-ec2` | `aula-cloud-ec2` |

Región: **us-east-1** para todo.

---

## Antes de empezar

1. `aws sts get-caller-identity` debe responder con la cuenta nueva.
2. Presupuesto de US$5 con alertas.
3. Carpeta `docs\evidencias\manual\` para capturas: cada bloque de esta guía es una evidencia.
4. Ten a mano el ID de cuenta (lo usarás en ARNs y nombres).

---

## Bloque 1 — DynamoDB

1. Consola → **DynamoDB** → **Create table**.
2. Table name: `PrismaEdu`.
3. Partition key: `pk` (String). Sort key: `sk` (String).
4. **Customize settings** → Capacity mode: **On-demand**.
5. Encryption: AWS owned key (por defecto).
6. **Create table**.

**Checkpoint:** la tabla debe quedar en estado *Active* y con modo *On-demand*. En la plantilla es `BillingMode: PAY_PER_REQUEST`, `pk`/`sk` String y SSE.

---

## Bloque 2 — Rol IAM para la Lambda

1. Consola → **IAM** → **Roles** → **Create role**.
2. Trusted entity: **AWS service** → **Lambda**.
3. Permissions: marca `AWSLambdaBasicExecutionRole`.
4. Role name: `PrismaEdu-api-role`.
5. **Create role**.
6. Abre el rol → **Add permissions** → **Create inline policy** → pestaña **JSON**:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:Query"
      ],
      "Resource": "arn:aws:dynamodb:us-east-1:TU_CUENTA:table/PrismaEdu"
    }
  ]
}
```

7. Nombre de la política: `PrismaEdu-dynamodb`.

**Checkpoint:** el rol debe tener exactamente dos políticas: la administrada de logs y la inline con cuatro acciones sobre una tabla. En IaC eso es el bloque `Policies` de `FuncionApi`.

---

## Bloque 3 — Lambda

1. Consola → **Lambda** → **Create function** → **Author from scratch**.
2. Function name: `PrismaEdu-api`.
3. Runtime: **Python 3.12**. Architecture: **arm64**.
4. Execution role: **Use an existing role** → `PrismaEdu-api-role`.
5. **Create function**.
6. Pestaña **Code** → **Upload from** → **.zip file**:

```powershell
Compress-Archive -Path backend\api\app.py -DestinationPath api-prismaedu.zip -Force
```

El zip debe contener `app.py` en la raíz, no dentro de una carpeta.

7. **Configuration → General configuration → Edit**: Memory **512 MB**, Timeout **15 s**.
8. **Configuration → Environment variables → Edit**:
   - `TABLA` = `PrismaEdu`
   - `ORIGEN` = `*`
9. **Deploy** (si la consola lo pide tras subir el código).

**Checkpoint:** runtime Python 3.12, arm64, 512 MB, 15 s, y las dos variables. En IaC: `Globals` + `Environment`.

---

## Bloque 4 — API Gateway HTTP API

1. Consola → **API Gateway** → **Create API** → **HTTP API** → **Build**.
2. API name: `PrismaEdu-api`.
3. **Next** → Configure routes: déjalo vacío → **Next**.
4. Define stages: `$default`, **Auto-deploy** activado → **Next** → **Create**.
5. Pestaña **Integrations** → **Manage integrations** → **Create**:
   - Integration type: **Lambda**.
   - Function: `PrismaEdu-api`.
   - Payload format version: **2.0**.
   - **Create**.
6. Pestaña **Routes** → **Create**:
   - Method: **ANY**.
   - Path: `/{proxy+}`.
   - Integration: la que acabas de crear.
   - **Create**.
7. Pestaña **CORS** → **Configure**:
   - Access-Control-Allow-Origin: `*`
   - Access-Control-Allow-Headers: `content-type,authorization`
   - Access-Control-Allow-Methods: `GET,POST,OPTIONS`
   - **Save**.
8. Copia la **Invoke URL** (termina en `execute-api.us-east-1.amazonaws.com`).

**Checkpoint:** ruta `ANY /{proxy+}`, integración Lambda con payload 2.0, CORS con `authorization`. Verifica el permiso: Lambda → **Configuration → Permissions → Resource-based policy** debe mostrar `apigateway.amazonaws.com`. Si no está, el API devolverá 500.

Prueba rápida con el navegador: `https://<invoke-url>/auth/me` debe devolver `{"ok": false, "error": "Tu sesión expiró..."}` con código 401. Si devuelve 500, falta el permiso o el `TABLA` está mal.

---

## Bloque 5 — S3 + CloudFront + OAC

### 5.1 Bucket

1. **S3** → **Create bucket**.
2. Name: `prismaedu-frontend-TU_CUENTA-us-east-1`.
3. Región us-east-1. **Block all public access** activado.
4. Default encryption: **SSE-S3**.
5. **Create bucket**.

### 5.2 Distribución

1. **CloudFront** → **Create distribution**.
2. Origin domain: selecciona el bucket (endpoint REST `...s3.us-east-1.amazonaws.com`).
3. Origin access: **Origin access control settings** → **Create control setting**:
   - Name: `PrismaEdu-oac`
   - Signing behavior: **Sign requests**
   - Origin type: **S3**
4. Viewer protocol policy: **Redirect HTTP to HTTPS**.
5. Cache policy: **CachingOptimized**. Compression: activada.
6. Settings → Default root object: `index.html`.
7. **Create distribution**.
8. En el banner, **Copy policy** (o usa el JSON de abajo) y aplícalo en S3 → bucket → **Permissions → Bucket policy**.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PermitirSoloCloudFrontManual",
      "Effect": "Allow",
      "Principal": { "Service": "cloudfront.amazonaws.com" },
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::prismaedu-frontend-TU_CUENTA-us-east-1/*",
      "Condition": {
        "StringEquals": {
          "AWS:SourceArn": "arn:aws:cloudfront::TU_CUENTA:distribution/ID_DISTRIBUCION"
        }
      }
    }
  ]
}
```

9. Vuelve a la distribución → **Error pages** → **Create custom error response** dos veces:
   - 403 → Response page `/index.html` → Response code **200**.
   - 404 → igual.

**Checkpoint:** OAC con firma SigV4, raíz `index.html`, errores 403/404 reescritos a 200. Sin el `SourceArn` correcto, CloudFront devuelve 403.

---

## Bloque 6 — VPC, security group y EC2

1. **VPC** → **Create VPC** → **VPC only**.
   - Name: `PrismaEdu-vpc`
   - IPv4 CIDR: `10.1.0.0/16`
   - **Create VPC**.
2. **Subnets** → **Create subnet**:
   - VPC: la anterior.
   - Name: `PrismaEdu-subred`
   - AZ: `us-east-1a`
   - CIDR: `10.1.1.0/24`
   - **Enable auto-assign public IPv4**.
3. **Internet gateways** → **Create** → `PrismaEdu-igw` → **Attach to VPC**.
4. **Route tables** → **Create** → `PrismaEdu-rt` → VPC.
   - **Routes → Edit routes → Add route**: `0.0.0.0/0` → Internet Gateway.
   - **Subnet associations → Edit**: asocia la subred.
5. **Security groups** → **Create**:
   - Name: `PrismaEdu-sg`, VPC.
   - Inbound: SSH 22 desde **My IP**; HTTP 80 desde `0.0.0.0/0`.
   - Outbound: todo.
6. **EC2** → **Launch instance**:
   - Name: `PrismaEdu-ec2`
   - AMI: Amazon Linux 2023
   - Tipo: `t3.micro`
   - Key pair: opcional
   - Network: VPC y subred manuales, SG manual, **Auto-assign public IP** habilitado
   - User data (opcional, para la evidencia HTTP):

```bash
#!/bin/bash
dnf install -y httpd
echo "<h1>Aula Cloud - servidor manual</h1>" > /var/www/html/index.html
systemctl enable --now httpd
```

**Checkpoint:** instancia `running`, subred pública con ruta al IGW, SG con 22 restringido.

---

## Bloque 7 — Frontend

1. Edita `frontend\js\config.js` con la **Invoke URL manual**.
2. S3 → bucket manual → **Upload** → arrastra el **contenido** de `frontend\` (`index.html`, `styles.css`, `js/`).
3. CloudFront manual → **Invalidations** → `/*`.
4. Abre el dominio `https://xxxx.cloudfront.net`.

**Checkpoint:** carga la pantalla de acceso. Si sale error de configuración, `config.js` quedó con la URL de ejemplo.

---

## Bloque 8 — Prueba funcional

1. Registrar docente → crear curso → copiar código.
2. Incógnito: registrar estudiante → unirse con código.
3. Docente: quiz de 2 preguntas → publicar.
4. Estudiante: responder → nota automática.
5. Docente: calificar una tarea abierta.
6. DynamoDB → `PrismaEdu` → deben aparecer `USER#`, `COURSE#`, `ACT#`, `SUB#`.

Si todo funciona, la construcción manual está correcta.

---

## Bloque 9 — Validación cruzada con la pila (opción A)

Ahora despliega la misma arquitectura con la plantilla, usando los nombres fijos (no chocan con los de PrismaEdu).

### 9.1 Despliegue

Con CLI:

```powershell
$CUENTA = (aws sts get-caller-identity --query Account --output text)
aws s3 mb "s3://cfn-artefactos-$CUENTA-us-east-1" --region us-east-1
aws cloudformation package --template-file infra\template.yaml `
  --s3-bucket "cfn-artefactos-$CUENTA-us-east-1" `
  --output-template-file infra\packaged.yaml --region us-east-1
aws cloudformation deploy --template-file infra\packaged.yaml `
  --stack-name aula-cloud --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND `
  --region us-east-1 --parameter-overrides file://infra/parametros.json
```

O desde consola: sube `api.zip` al bucket de artefactos, cambia `CodeUri` por `s3://.../api.zip` en una copia de la plantilla y crea la pila con **Upload a template file**.

### 9.2 Tabla de equivalencias

| Propiedad | Manual | Pila | Cómo verificar |
|---|---|---|---|
| Tabla | `PrismaEdu` | `plataforma` | DynamoDB → capacidad On-demand, claves `pk`/`sk` |
| Cifrado | SSE por defecto | SSE activado | DynamoDB → Additional settings |
| Bucket | bloqueo público total | igual | S3 → Permissions |
| OAC | firma SigV4 | igual | CloudFront → Origins |
| Errores CF | 403/404 → 200 | igual | CloudFront → Error pages |
| Lambda | 512 MB, 15 s, arm64 | igual | Configuration |
| Rol | 4 acciones | igual | IAM → policy JSON |
| API | ANY /{proxy+} | igual | API Gateway → Routes |
| CORS | `*`, content-type, authorization | igual | API Gateway → CORS |
| VPC | 10.1.0.0/16 | 10.0.0.0/16 | VPC → CIDR (distinto a propósito) |
| EC2 | t3.micro | t3.micro | EC2 → Instance type |

La diferencia de CIDR es intencional para que puedas distinguir las dos redes; no afecta la equivalencia funcional.

### 9.3 Prueba de la pila

1. Copia `ApiUrl` de los Outputs.
2. Cambia `config.js` a esa URL y sube el frontend al bucket de la pila.
3. Invalida su distribución y repite la prueba funcional.

Deben comportarse idénticas. Esa comparación es una evidencia excelente para el documento: "construcción manual validada contra IaC".

---

## Bloque 10 — Limpieza

Cuando termines de comparar, elimina **uno** de los dos conjuntos. Recomendación: conserva la pila (es la que sustenta el entregable de IaC) y elimina lo manual.

Orden para borrar lo manual:

1. **CloudFront**: Disable → esperar estado *Deployed* → Delete (tarda ~15 min).
2. **S3**: vaciar el bucket → Delete.
3. **API Gateway**: Delete API.
4. **Lambda**: Delete function.
5. **IAM**: Delete role (después de la Lambda).
6. **DynamoDB**: Delete table.
7. **EC2**: Terminate instance → esperar → Delete security group.
8. **VPC**: detach/delete IGW, delete route table, subnet y VPC.

Si prefieres conservar lo manual, haz lo contrario con la pila: `aws cloudformation delete-stack --stack-name aula-cloud` (vacía antes el bucket del frontend).

---

## Errores frecuentes

| Síntoma | Causa | Solución |
|---|---|---|
| 500 en todas las rutas | Falta permiso de API Gateway sobre Lambda | Lambda → Permissions → verifica `apigateway.amazonaws.com` |
| 403 al abrir el sitio | Bucket policy sin `SourceArn` o con otra distribución | Corrige el ARN y espera unos minutos |
| El login falla solo en el navegador | CORS sin `authorization` | Agrega el header en la configuración de CORS |
| `Runtime.ImportModuleError` | `app.py` dentro de una carpeta en el zip | Rehaz el zip con `app.py` en la raíz |
| 502/504 | Timeout o memoria insuficientes | 15 s y 512 MB |
| El sitio carga pero la API no responde | `config.js` con la URL de la pila | Cambia la URL y re-sube |
| La pila falla con "already exists" | Nombres sin el prefijo PrismaEdu | Renombra lo manual |
