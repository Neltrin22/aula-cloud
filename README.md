# Aula Cloud — Plataforma educativa serverless

Proyecto Final de **Cloud Computing (UDEA, 2026)**. Aplicación web en AWS donde un docente crea cursos y evaluaciones interactivas, los estudiantes se inscriben con un código, responden con progreso en tiempo real y reciben calificación automática o retroalimentación manual.

## Funcionalidades principales

- **Autenticación por rol** (`Docente` y `Estudiante`) con selector visual de perfil y modo claro/oscuro persistente.
- **Cursos con código único**: el docente crea cursos con identidad cromática propia y comparte un código de 6 caracteres; el estudiante se une al instante.
- **Actividades interactivas**:
  - *Quiz interactivo*: opción múltiple, verdadero/falso y respuesta abierta, con barra de progreso en vivo y autocalificación inmediata.
  - *Tarea abierta*: entrega textual evaluada manualmente por el docente con nota y retroalimentación.
- **Métricas académicas y operativas**:
  - Estudiante: barra de avance del curso, estados (`Pendiente`, `Vence pronto`, `Vencida`, `Calificada`) y anillo porcentual SVG de desempeño.
  - Docente: KPIs de entregas recibidas, pendientes por calificar y promedio grupal.
  - Estado Cloud en vivo: indicador de salud y latencia contra `GET /health` en la barra lateral.

## Arquitectura

```
Usuario (Navegador)
  │ HTTPS
  ▼
CloudFront (*.cloudfront.net)
  │ OAC (SigV4)
  ▼
S3 (frontend estático privado + SSE)
  │
  │ fetch JSON + Bearer token (CORS restringido a CloudFront)
  ▼
API Gateway (HTTP API: GET /health, ANY /{proxy+})
  │
  ▼
Lambda "aula-cloud-api" (Python 3.12, arm64, 512 MB)
  │
  ├──► DynamoDB "plataforma" (single-table, On-Demand, SSE)
  └──► CloudWatch (Logs JSON 14 días + Alarma de errores + Dashboard)

VPC 10.0.0.0/16 ─ Subred pública 10.0.1.0/24 ─ IGW ─ EC2 t3.micro (AL2023, IMDSv2, EBS gp3 cifrado)
```

## Modelo de datos (tabla única `plataforma`)

| PK | SK | Contenido |
|---|---|---|
| `USER#<correo>` | `PROFILE` | Perfil, rol y hash `scrypt` + sal |
| `USER#<id>` | `COURSE#<curso>` | Membresía (`DOCENTE` o `ESTUDIANTE`) |
| `COURSE#<curso>` | `META` | Nombre, código y docente titular |
| `COURSE#<curso>` | `ACT#<actividad>` | Actividad, puntaje, fecha límite y preguntas |
| `ACT#<actividad>` | `SUB#<estudiante>` | Entrega, respuestas, estado, nota y feedback |
| `CODE#<código>` | `COURSE` | Índice único para inscripción por código |
| `CONFIG` | `JWT` | Secreto de firma HMAC-SHA256 |

## API REST

| Método | Ruta | Quién | Descripción |
|---|---|---|---|
| GET | `/health` | público | Estado operativo y región de la API |
| POST | `/auth/register` | público | Crea cuenta y devuelve token |
| POST | `/auth/login` | público | Inicia sesión |
| GET | `/auth/me` | autenticado | Perfil actual |
| GET | `/cursos` | autenticado | Cursos del usuario |
| POST | `/cursos` | docente | Crea curso + código de 6 caracteres |
| POST | `/cursos/unirse` | estudiante | Inscripción mediante código |
| GET | `/cursos/{id}` | miembro | Detalle del curso, actividades y estado |
| POST | `/cursos/{id}/actividades` | docente | Publica quiz o tarea |
| GET | `/cursos/{id}/actividades/{aid}` | miembro | Actividad (docente incluye entregas) |
| POST | `/cursos/{id}/actividades/{aid}/entregas` | estudiante | Envía respuestas y autocalifica |
| POST | `/cursos/{id}/actividades/{aid}/calificar` | docente | Registra nota y retroalimentación |

## Estructura del repositorio

```
aula-cloud/
├─ frontend/
│  ├─ index.html                # SPA con favicon SVG e inicialización de tema
│  ├─ styles.css                # Sistema de diseño claro/oscuro, KPIs y animaciones
│  └─ js/{config,api,app}.js    # Cliente HTTP (/health + Bearer) y vistas
├─ backend/api/app.py           # Router, auth scrypt/HMAC, negocio y logs JSON
├─ infra/
│  ├─ template.yaml             # 19 recursos AWS (SAM / CloudFormation)
│  └─ parametros.example.json
├─ docs/
│  ├─ documento-tecnico.md      # Entregable técnico completo
│  ├─ arquitectura.drawio       # Diagrama editable en Draw.io
│  ├─ guia-consola-manual.md
│  └─ evidencias/
├─ deploy.ps1                   # Despliegue integral en un solo comando
├─ PASO_A_PASO.md
└─ README.md
```

## Despliegue en un comando

Requisitos: AWS CLI autenticado en `us-east-1`.

```powershell
.\deploy.ps1
```

El script empaqueta la plantilla SAM, despliega los 19 recursos de CloudFormation, actualiza automáticamente `frontend/js/config.js` con el `ApiUrl`, sincroniza `frontend/` hacia el bucket S3 privado e invalida la caché de CloudFront. El detalle manual paso a paso está en **[PASO_A_PASO.md](PASO_A_PASO.md)**.

## Seguridad, Observabilidad y Costos

- **Seguridad**: Contraseñas derivadas con `scrypt` y sal única, tokens `HMAC-SHA256` (12 h), bucket S3 100 % privado con CloudFront OAC, CORS restringido al dominio de CloudFront, rol IAM limitado a 4 acciones sobre la tabla y nodo EC2 con **IMDSv2 obligatorio** + volumen EBS `gp3` cifrado.
- **Observabilidad**: Logs JSON estructurados por petición en `/aws/lambda/aula-cloud-api-logs` (retención de 14 días), alarma automática `aula-cloud-errores-api` y dashboard `aula-cloud` en CloudWatch.
- **Costos**: ≈ **US$1.09/mes** con la instancia EC2 apagada tras las pruebas.

## Equipo

- [Nombre 1] — Infraestructura como código, red y seguridad
- [Nombre 2] — Backend serverless y modelo single-table
- [Nombre 3] — Frontend, observabilidad y documentación
