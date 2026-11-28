# Paso a paso — Aula Cloud (Proyecto Final, 25 %)

**Entrega:** 29 de noviembre de 2026, 11:59 p. m. → **subir el 28**
**Tiempo total:** 6–8 horas de trabajo, repartidas en las semanas que quedan.

Aula Cloud es una plataforma educativa: el docente crea cursos y actividades interactivas, los estudiantes se inscriben con un código, responden y el docente califica.

---

## Qué incluye y qué requisito cumple

| Requisito del enunciado | Cómo se cumple |
|---|---|
| Frontend estático en S3/Blob | `frontend/` publicado en S3 privado + CloudFront |
| Backend serverless | API Gateway HTTP API + Lambda (Python 3.12) |
| Base de datos | DynamoDB `plataforma` (on-demand) |
| EC2 o VM | `t3.micro` en subred pública (se puede apagar) |
| VPC con subred pública | VPC 10.0.0.0/16 + subred 10.0.1.0/24 + IGW |
| IAM y mínimo privilegio | Un rol creado automáticamente con solo las 4 acciones de DynamoDB que usa |
| Flujo formulario → API → almacenamiento → respuesta | Registro, cursos, actividades y entregas |
| CloudWatch | Logs JSON (retención 14 días), alarma de errores y dashboard creados por IaC |
| Calculadora de costos | Captura de AWS Pricing Calculator (`12-pricing-calculator.png`) + AWS Budgets |

> **Sobre IAM:** es gratis. Los usuarios, roles y políticas no tienen costo; lo que costaba era el dominio y la hosted zone de Route 53, y eso ya se eliminó. No tienes que crear roles a mano: CloudFormation crea el rol de la Lambda con permisos mínimos.

> **Sobre el dominio:** se usa el dominio gratuito de CloudFront (`https://xxxx.cloudfront.net`), que el profesor permite. No hay Route 53 ni ACM.

---

## Fase 0 — Cuenta nueva y credenciales (35 min)

> La cuenta anterior quedó suspendida. Su factura pendiente **se sigue cobrando** y no se cancela por cerrar la cuenta; págala para no afectar tu historial. No reutilices sus access keys.

### 0.1 Verifica la cuenta nueva

En **Billing and Cost Management → Home** confirma:

- Plan de la cuenta: **Free** (con créditos) o **Paid**.
- Saldo de créditos y fecha de vencimiento.
- Que el plan Free termina a los **6 meses** o al agotar los créditos; después la cuenta se cierra automáticamente (tienes 90 días para pasar a Paid).

### 0.2 Protege la cuenta

1. MFA en la cuenta raíz: menú de la cuenta → **Security credentials** → **Assign MFA device**.
2. **IAM** → **Users** → **Create user** → `aula-cloud` → **Attach policies directly** → `AdministratorAccess`.
3. Abre el usuario → **Security credentials** → **Create access key** → *Application running outside AWS*.
4. Guarda el Access key ID y el Secret.

### 0.3 Configura el CLI

```powershell
aws configure
# Access key nueva
# Secret nueva
# Región: us-east-1
# Formato: json

aws sts get-caller-identity
```

Debe devolver el `Account` de la **cuenta nueva** y un `Arn`. Si el número de cuenta no cambió, el perfil quedó con las credenciales viejas: vuelve a ejecutar `aws configure`.

Si prefieres separar perfiles:

```powershell
aws configure --profile aula
$env:AWS_PROFILE = "aula"   # solo para esta sesión de PowerShell
aws sts get-caller-identity
```

---

## Fase 1 — Presupuesto (15 min)

1. **Billing and Cost Management** → **Budgets** → **Create budget** → **Monthly cost budget**.
2. Monto **5 USD**, alertas al 50 %, 80 % y 100 %.
3. Opcional: **CloudWatch** → **Alarms** → **Billing** → **Total Estimated Charge** > 2 USD.

Captura esta pantalla: es evidencia de la sección de costos.

---

## Fase 2 — Repositorio (5 min)

```powershell
cd C:\Users\USER\Downloads\proyecto-final-cloud
git init
git add .
git commit -m "Aula Cloud: plataforma educativa serverless"
```

Crea el repo en GitHub y sube:

```powershell
git remote add origin https://github.com/TU-USUARIO/aula-cloud.git
git branch -M main
git push -u origin main
```

Copia los parámetros:

```powershell
Copy-Item infra\parametros.example.json infra\parametros.json
```

Puedes dejar `MiIpCidr` vacío (sin SSH) o poner tu IP. Para saberla: https://checkip.amazonaws.com

---

## Fase 3 y 4 — Desplegar backend + publicar frontend

Opción recomendada (todo automatizado en un solo comando):

```powershell
.\deploy.ps1
```

O paso a paso con AWS CLI:

```powershell
$CUENTA = (aws sts get-caller-identity --query Account --output text)
$ARTEFACTOS = "cfn-artefactos-$CUENTA-us-east-1"
aws s3 mb "s3://$ARTEFACTOS" --region us-east-1

aws cloudformation package `
  --template-file infra\template.yaml `
  --s3-bucket $ARTEFACTOS `
  --output-template-file infra\packaged.yaml `
  --region us-east-1

aws cloudformation deploy `
  --template-file infra\packaged.yaml `
  --stack-name aula-cloud `
  --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND `
  --region us-east-1 `
  --parameter-overrides file://infra/parametros.json
```

Tarda 15–25 minutos. Al final: `Successfully created/updated stack - aula-cloud`.

Salidas:

```powershell
aws cloudformation describe-stacks --stack-name aula-cloud --region us-east-1 `
  --query "Stacks[0].Outputs" --output table
```

| Output | Uso |
|---|---|
| `ApiUrl` | Va en `frontend/js/config.js` |
| `BucketFrontend` | Para el `s3 sync` |
| `DistribucionId` | Para invalidar la caché |
| `UrlSitio` | URL pública de la plataforma |
| `IpInstancia` | IP de la EC2 |

Si falla:

```powershell
aws cloudformation describe-stack-events --stack-name aula-cloud --region us-east-1 `
  --query "StackEvents[?ResourceStatus=='CREATE_FAILED'].[LogicalResourceId,ResourceStatusReason]" --output table
```

Errores típicos:

| Error | Solución |
|---|---|
| `Bucket name already exists` | Cambia `BucketName` en la plantilla |
| `ROLLBACK_COMPLETE` | `aws cloudformation delete-stack --stack-name aula-cloud` y reintenta |
| `InvalidClientTokenId` | Credenciales vencidas |
| `Circular dependency` | No debería ocurrir; revisa que no editaste la plantilla |

---

## Fase 4 — Publicar el frontend (10 min)

Edita `frontend\js\config.js`:

```javascript
window.APP_CONFIG = {
  API_URL: "https://abc123.execute-api.us-east-1.amazonaws.com"
};
```

Sin barra final. Luego:

```powershell
$BUCKET = aws cloudformation describe-stacks --stack-name aula-cloud --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='BucketFrontend'].OutputValue" --output text
aws s3 sync frontend\ "s3://$BUCKET" --delete

$DIST = aws cloudformation describe-stacks --stack-name aula-cloud --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='DistribucionId'].OutputValue" --output text
aws cloudfront create-invalidation --distribution-id $DIST --paths "/*"
```

Abre la URL:

```powershell
Start-Process (aws cloudformation describe-stacks --stack-name aula-cloud --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='UrlSitio'].OutputValue" --output text)
```

---

## Fase 5 — Probar la plataforma (30 min)

Haz esta prueba completa; es la que vas a mostrar en el video.

### 5.1 Docente

1. **Crear cuenta** → rol **Docente** → correo `docente@udea.edu.co`, contraseña de 8+ caracteres.
2. **Crear curso** → "Bases de Datos" → copia el código de 6 caracteres.

### 5.2 Estudiante

En una ventana de incógnito (para no cerrar la sesión del docente):

1. **Crear cuenta** → rol **Estudiante**.
2. **Unirme a un curso** → pega el código.
3. Entra al curso: todavía no hay actividades.

### 5.3 Actividad interactiva

Vuelve a la sesión del docente:

1. Abre el curso → **Nueva actividad**.
2. Título: "Quiz de normalización", tipo **Quiz interactivo**, puntaje 5.
3. Agrega dos preguntas de opción múltiple, marca la correcta en cada una.
4. **Publicar actividad**.

### 5.4 Responder y calificar

1. Estudiante → abre el quiz → responde → **Enviar respuestas**.
2. El quiz se califica solo: debe mostrar la nota y la revisión con las correctas.
3. Docente → abre la actividad → ve la entrega → ajusta la nota o deja retroalimentación → **Guardar calificación**.

### 5.5 Tarea abierta

1. Docente → **Nueva actividad** → tipo **Tarea abierta**.
2. Estudiante → responde el texto → envía.
3. Docente → califica con nota y comentario.

### 5.6 Verificar en AWS

- **DynamoDB** → tabla `plataforma` → items con `USER#`, `COURSE#`, `ACT#`, `SUB#`.
- **CloudWatch** → Log group `/aws/lambda/aula-cloud-api-logs` (logs JSON con latencia), alarma `aula-cloud-errores-api` y dashboard `aula-cloud`.
- **CloudFront** → distribución con estado *Deployed* y CORS validado.
- **AWS Pricing Calculator** → https://calculator.aws → arma la estimación mensual (~US$1.09/mes) y toma captura.

---

## Fase 6 — Evidencias (30 min)

Guarda en `docs\evidencias\` con estos nombres exactos (ya enlazados en `docs\documento-tecnico.md`):

| Archivo | Evidencia | Qué mostrar |
|---|---|---|
| `01-login.png` | Login / registro | Pantalla de acceso (puedes mostrar también el modo oscuro) |
| `02-panel-docente.png` | Panel del docente | Cursos con acentos de color y formulario de creación |
| `03-curso-codigo.png` | Curso con código | Código de invitación visible en la cabecera |
| `04-editor-quiz.png` | Editor de quiz | Preguntas configuradas y opción correcta marcada |
| `05-panel-estudiante.png` | Curso vista estudiante | KPIs de progreso del curso y actividad pendiente |
| `06-quiz-calificado.png` | Quiz calificado | Anillo porcentual SVG, nota automática y revisión |
| `07-calificacion-manual.png` | Calificación docente | KPIs del grupo + acordeón desplegado con nota y feedback |
| `08-dynamodb-items.png` | DynamoDB | Ítems `USER#`, `COURSE#`, `ACT#`, `SUB#` en `plataforma` |
| `09-cloudfront-s3.png` | CloudFront + S3 | Distribución activa y bloqueo público del bucket |
| `10-ec2-vpc.png` | EC2 y VPC | Página web oscura del nodo EC2 (IMDSv2) + consola VPC |
| `11-cloudwatch.png` | CloudWatch | Dashboard `aula-cloud` de 4 paneles + logs JSON |
| `12-pricing-calculator.png` | Calculadora de costos | Estimación mensual en **AWS Pricing Calculator** (requisito del PDF) |

---

## Fase 7 — Documento, diagrama y video (2–3 días)

- Documento: parte de `docs\documento-tecnico.md` y complétalo con las capturas. Exporta a PDF.
- Diagrama: abre `docs\arquitectura.drawio` en [app.diagrams.net](https://app.diagrams.net), ajusta y exporta PNG.
- Video (1–3 min):

| Tiempo | Contenido |
|---|---|
| 0:00–0:15 | Problema y arquitectura |
| 0:15–0:40 | Docente crea curso y actividad |
| 0:40–1:10 | Estudiante se inscribe y responde |
| 1:10–1:35 | Calificación automática y manual |
| 1:35–2:00 | Consola AWS: DynamoDB, CloudWatch, costos |
| 2:00–2:15 | Conclusiones |

---

## Fase 8 — Costos y limpieza

| Servicio | Consumo | Costo mensual |
|---|---|---|
| S3 (frontend) | <1 GB | US$0.03 |
| CloudFront | <10 GB | US$0.00 |
| Lambda | <20 000 invocaciones | US$0.00 |
| API Gateway | <20 000 requests | US$0.02 |
| DynamoDB | <1 GB on-demand | US$0.05 |
| CloudWatch | logs | US$0.10 |
| EC2 t3.micro | 20 h/mes | US$0.25 |
| EBS 8 GB | mientras exista | US$0.64 |
| **Total** | | **≈ US$1.10/mes** |

Sin dominio ni Route 53. Apaga la EC2 cuando no la uses:

```powershell
$INSTANCIA = (aws cloudformation describe-stack-resources --stack-name aula-cloud --region us-east-1 --query "StackResources[?ResourceType=='AWS::EC2::Instance'].PhysicalResourceId" --output text)
aws ec2 stop-instances --instance-ids $INSTANCIA --region us-east-1
```

**Limpieza final (después de la nota):**

```powershell
$BUCKET = aws cloudformation describe-stacks --stack-name aula-cloud --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='BucketFrontend'].OutputValue" --output text
aws s3 rm "s3://$BUCKET" --recursive
aws cloudformation delete-stack --stack-name aula-cloud --region us-east-1
```

---

## Problemas frecuentes

| Síntoma | Causa | Solución |
|---|---|---|
| "No se pudo conectar con la API" | `config.js` con la URL de ejemplo | Copia el `ApiUrl` real y vuelve a subir |
| Login responde 401 | Credenciales mal escritas o cuenta de otro rol | Verifica correo y contraseña |
| "No tienes acceso a este curso" | El estudiante no se inscribió | Únete con el código |
| El quiz no califica solo | Alguna pregunta es abierta | Es correcto: esas las califica el docente |
| CORS en el navegador | La API no tiene el origen permitido | La plantilla ya permite `*`; revisa que desplegaste la última versión |
| Error 502/504 | Timeout de la Lambda | Revisa CloudWatch; la operación normal tarda <1 s |

---

## Checklist de entrega

- [ ] Sitio cargando en la URL de CloudFront.
- [ ] Registro de docente y de estudiante funcionando.
- [ ] Curso creado y estudiante inscrito con código.
- [ ] Quiz con calificación automática.
- [ ] Tarea con calificación manual.
- [ ] EC2 y VPC evidenciadas.
- [ ] Documento PDF con capturas y conclusiones.
- [ ] Diagrama `.drawio` + `.png`.
- [ ] Video de 1–3 min.
- [ ] Repo con README y `infra/template.yaml`.
- [ ] Presupuesto activo y EC2 apagada.
- [ ] Entrega subida el 28 de noviembre.
