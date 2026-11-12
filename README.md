# Aula Cloud — Plataforma educativa serverless

Proyecto Final de **Cloud Computing (UDEA, 2026)**. Aplicación web donde un docente crea cursos y actividades interactivas, los estudiantes se inscriben con un código, responden y reciben calificación automática o manual.

## Funcionalidades

- **Registro y login** con dos roles: docente y estudiante.
- **Cursos**: el docente los crea y comparte un código de 6 caracteres; el estudiante se inscribe con ese código.
- **Actividades**:
  - *Quiz interactivo*: opción múltiple, verdadero/falso y respuesta abierta. Las preguntas cerradas se califican automáticamente.
  - *Tarea abierta*: el estudiante escribe su respuesta y el docente la califica.
- **Calificación**: nota, retroalimentación y revisión pregunta por pregunta.
- **Fecha límite** opcional por actividad.

## Arquitectura

```
Usuario
  │ HTTPS
  ▼
CloudFront (dominio gratuito *.cloudfront.net)
  │ OAC
  ▼
S3 (frontend estático, privado)
  │
  │ fetch JSON + Bearer token
  ▼
API Gateway (HTTP API, ruta ANY /{proxy+})
  │
  ▼
Lambda "api" (Python 3.12, arm64)
  │
  ▼
DynamoDB "plataforma" (on-demand)

VPC 10.0.0.0/16 ─ subred pública 10.0.1.0/24 ─ IGW ─ EC2 t3.micro (IaaS)
CloudWatch: logs y métricas de la función
```

Una sola función Lambda enruta todas las rutas: menos latencia de arranque en frío, un único rol IAM y un despliegue más simple. La EC2 existe como evidencia del componente IaaS y puede estar apagada.

## Modelo de datos (tabla única)

| PK | SK | Contenido |
|---|---|---|
| `USER#<correo>` | `PROFILE` | Perfil, rol y hash de contraseña |
| `USER#<id>` | `COURSE#<curso>` | Membresía (DOCENTE o ESTUDIANTE) |
| `COURSE#<curso>` | `META` | Nombre, código, docente |
| `COURSE#<curso>` | `ACT#<actividad>` | Actividad y preguntas |
| `ACT#<actividad>` | `SUB#<estudiante>` | Entrega, nota y feedback |
| `CODE#<código>` | `COURSE` | Índice para unirse con código |
| `CONFIG` | `JWT` | Secreto para firmar tokens |

Sin GSI: todas las consultas se resuelven por clave de partición.

## API

| Método | Ruta | Quién | Descripción |
|---|---|---|---|
| POST | `/auth/register` | público | Crea la cuenta y devuelve token |
| POST | `/auth/login` | público | Inicia sesión |
| GET | `/auth/me` | autenticado | Perfil actual |
| GET | `/cursos` | autenticado | Cursos del usuario |
| POST | `/cursos` | docente | Crea curso + código |
| POST | `/cursos/unirse` | estudiante | Inscripción por código |
| GET | `/cursos/{id}` | miembro | Curso y actividades |
| POST | `/cursos/{id}/actividades` | docente | Crea actividad |
| GET | `/cursos/{id}/actividades/{aid}` | miembro | Actividad; el docente ve entregas |
| POST | `/cursos/{id}/actividades/{aid}/entregas` | estudiante | Responde |
| POST | `/cursos/{id}/actividades/{aid}/calificar` | docente | Nota y feedback |

## Estructura

```
proyecto-final-cloud/
├─ frontend/
│  ├─ index.html
│  ├─ styles.css
│  └─ js/{config,api,app}.js
├─ backend/api/app.py        # API completa (router + lógica)
├─ infra/
│  ├─ template.yaml          # 16 recursos
│  └─ parametros.example.json
├─ docs/
│  ├─ documento-tecnico.md
│  ├─ arquitectura.drawio
│  └─ evidencias/
├─ PASO_A_PASO.md
└─ README.md
```

## Despliegue rápido

Requisitos: AWS CLI configurado en `us-east-1`.

```powershell
Copy-Item infra\parametros.example.json infra\parametros.json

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

Después:

1. Copia el output `ApiUrl` en `frontend/js/config.js`.
2. `aws s3 sync frontend\ s3://<BucketFrontend> --delete`
3. Invalida CloudFront con `--paths "/*"`.

El detalle completo está en **[PASO_A_PASO.md](PASO_A_PASO.md)**.

## Seguridad

- Contraseñas con **scrypt** (sal aleatoria por usuario); nunca se guardan en texto plano.
- Token **HMAC-SHA256** con expiración de 12 horas; el secreto se genera solo y vive en DynamoDB.
- Autorización por rol y por membresía en cada ruta.
- Bucket privado con bloqueo total de acceso público y CloudFront por OAC.
- Rol IAM con solo `GetItem`, `PutItem`, `UpdateItem` y `Query` sobre la tabla.
- Los estudiantes no reciben las respuestas correctas antes de entregar.

## Costos

≈ **US$1.10/mes** con la EC2 detenida (S3, CloudFront, Lambda, API Gateway y DynamoDB caben en la capa gratuita). Sin dominio ni Route 53.

## Equipo

- [Nombre 1] — infraestructura y red
- [Nombre 2] — backend y modelo de datos
- [Nombre 3] — frontend, observabilidad y documentación
