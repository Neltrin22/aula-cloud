# Aula Cloud — Plataforma educativa serverless sobre AWS

**Curso:** Cloud Computing
**Docente:** Juan Pablo Arango
**Integrantes:** Daniela Vela Velasquez, Andrés David Ocampo, Nelson Alcides Puerta
**Universidad de Antioquia — 2026**
**Repositorio:** https://github.com/Neltrin22/aula-cloud.git
**Video:** [URL del video]
**Sitio:** https://dp23rws7107ke.cloudfront.net/#/login

---

## 1. Resumen ejecutivo

Aula Cloud es una plataforma educativa desplegada íntegramente sobre servicios administrados de AWS. Permite que un docente cree cursos y publique actividades interactivas, que los estudiantes se inscriban mediante un código y que ambos gestionen el ciclo de entrega y calificación.

El frontend es una aplicación de una sola página (SPA) en JavaScript sin frameworks, alojada en un bucket S3 privado y distribuida por Amazon CloudFront con Origin Access Control. El backend es una función AWS Lambda en Python 3.12 expuesta mediante API Gateway HTTP API, con una tabla DynamoDB de diseño single-table como única base de datos. La infraestructura completa —16 recursos— se declara en una plantilla de CloudFormation con transformación SAM y se despliega con dos comandos.

El costo mensual estimado con la instancia EC2 detenida es de **US$1.10**, y no requiere dominio propio: se usa el dominio gratuito de CloudFront.

---

## 2. Problema y alcance

### 2.1 Contexto

[COMPLETAR: describe la necesidad. Ej.: en los cursos de ingeniería las actividades se entregan por correo y se califican en hojas de cálculo, lo que genera pérdida de entregas, notas dispersas y poca retroalimentación.]

### 2.2 Alcance

Incluye:

- Registro e inicio de sesión con roles **docente** y **estudiante**.
- Creación de cursos con código de invitación.
- Inscripción de estudiantes mediante código.
- Actividades tipo **quiz** (opción múltiple, verdadero/falso y respuesta abierta) y **tarea** abierta.
- Calificación automática de preguntas cerradas y calificación manual con retroalimentación.
- Fecha límite opcional y control de entrega única.

No incluye:

- Recuperación de contraseña por correo.
- Carga de archivos adjuntos.
- Notificaciones.
- Múltiples docentes por curso.

Estas exclusiones se justifican por el alcance del curso y se retoman en las conclusiones como trabajo futuro.

---

## 3. Arquitectura

![Diagrama de arquitectura](arquitectura.png)

### 3.1 Componentes

| Capa | Servicio | Función |
|---|---|---|
| Presentación | S3 + CloudFront (OAC) | Sirve la SPA por HTTPS desde un bucket privado |
| API | API Gateway HTTP API | Expone las rutas, aplica CORS y enruta a la Lambda |
| Cómputo | Lambda Python 3.12 (arm64) | Autenticación, reglas de negocio y acceso a datos |
| Datos | DynamoDB on-demand | Persistencia single-table |
| Red | VPC + subred pública + IGW | Aísla la instancia EC2 y le da salida |
| IaaS | EC2 t3.micro | Evidencia del componente de infraestructura |
| Observabilidad | CloudWatch | Logs y métricas de la función |
| Seguridad | IAM | Rol de ejecución con permisos mínimos |

### 3.2 Flujo de una petición

1. El navegador carga la SPA desde CloudFront.
2. La SPA envía `POST /auth/login`; la Lambda valida la contraseña con scrypt y devuelve un token firmado.
3. Cada petición posterior incluye `Authorization: Bearer <token>`.
4. API Gateway invoca la Lambda, que verifica el token, valida el rol y la membresía al curso y opera sobre DynamoDB.
5. La respuesta JSON actualiza la vista sin recargar la página.

### 3.3 Decisiones de diseño

| Decisión | Alternativa | Por qué |
|---|---|---|
| Una sola Lambda con router | Una función por endpoint | Menos roles y despliegues; el tráfico del curso no exige escalado independiente |
| Tabla única DynamoDB | Varias tablas o RDS | Un solo recurso, sin joins ni servidor; consultas por clave de partición |
| Token HMAC propio | Amazon Cognito | Cognito agrega un flujo de UI y configuración que excede el alcance; el token propio demuestra el concepto de sesión sin costo |
| scrypt de la librería estándar | bcrypt/argon2 | Sin dependencias externas en el paquete de despliegue |
| SPA sin frameworks | React/Next | Build cero, despliegue directo a S3 y menos superficie de error |
| CloudFront + OAC | Bucket público | HTTPS, caché y bucket privado (requisito de seguridad) |
| Lambda fuera de la VPC | Lambda en subred privada | Evita NAT Gateway (≈US$32/mes) y timeouts |

---

## 4. Modelo de datos

Diseño **single-table** con clave compuesta `pk` / `sk`:

| PK | SK | Atributos principales |
|---|---|---|
| `USER#<correo>` | `PROFILE` | id, nombre, rol, hash, sal |
| `USER#<id>` | `COURSE#<curso>` | rol, nombre_curso, código |
| `COURSE#<curso>` | `META` | nombre, código, docente_id |
| `COURSE#<curso>` | `ACT#<actividad>` | título, tipo, puntaje, preguntas, fecha límite |
| `ACT#<actividad>` | `SUB#<estudiante>` | respuestas, texto, estado, nota, feedback |
| `CODE#<código>` | `COURSE` | curso_id |
| `CONFIG` | `JWT` | secreto de firma |

**Por qué funciona sin GSI:** cada acceso parte de una entidad conocida (el usuario autenticado, el curso abierto o la actividad). Las consultas usan `Query` con `begins_with` sobre la `sk`, y el orden cronológico de la `sk` (`fecha#uuid`) permite listar lo más reciente primero.

![Items en DynamoDB](evidencias/dynamodb-items.png)

---

## 5. API

| Método | Ruta | Autorización |
|---|---|---|
| POST | `/auth/register` | pública |
| POST | `/auth/login` | pública |
| GET | `/auth/me` | token |
| GET | `/cursos` | token |
| POST | `/cursos` | rol DOCENTE |
| POST | `/cursos/unirse` | rol ESTUDIANTE |
| GET | `/cursos/{id}` | membresía |
| POST | `/cursos/{id}/actividades` | docente del curso |
| GET | `/cursos/{id}/actividades/{aid}` | membresía |
| POST | `/cursos/{id}/actividades/{aid}/entregas` | estudiante del curso |
| POST | `/cursos/{id}/actividades/{aid}/calificar` | docente del curso |

Todas las respuestas son JSON. Los errores usan el formato `{"ok": false, "error": "mensaje"}` con el código HTTP correspondiente (400, 401, 403, 404, 409, 500).

---

## 6. Servicios utilizados y justificación

| Servicio | Configuración | Justificación |
|---|---|---|
| Amazon S3 | Bucket privado, SSE-S3, bloqueo público total | Durabilidad y costo mínimo para el frontend |
| Amazon CloudFront | OAC, HTTPS, PriceClass_100 | CDN y TLS sin costo en el volumen del proyecto |
| API Gateway | HTTP API, CORS, ruta `ANY /{proxy+}` | Punto de entrada administrado y barato |
| AWS Lambda | Python 3.12, 512 MB, arm64 | Pago por invocación y arquitectura Graviton más económica |
| Amazon DynamoDB | Tabla `plataforma`, on-demand, SSE | Latencia de milisegundos sin administración |
| Amazon VPC | 10.0.0.0/16, subred 10.0.1.0/24, IGW | Requisito de red y aislamiento de la EC2 |
| Amazon EC2 | t3.micro, Amazon Linux 2023 | Evidencia del componente IaaS |
| AWS IAM | Rol con 4 acciones sobre una tabla | Mínimo privilegio |
| Amazon CloudWatch | Logs y métricas | Observabilidad sin agentes |

---

## 7. Seguridad

### 7.1 Autenticación

- Contraseñas con **scrypt** (`n=2^14, r=8, p=1`), sal aleatoria de 16 bytes por usuario y comparación en tiempo constante (`hmac.compare_digest`). Nunca se almacena la contraseña.
- Token propio con payload `{sub, correo, rol, exp}` firmado con **HMAC-SHA256** y expiración de 12 horas.
- El secreto de firma se genera automáticamente la primera vez y se guarda en DynamoDB; en producción se reemplazaría por AWS Secrets Manager o KMS.

### 7.2 Autorización

- Verificación de rol en cada operación (`DOCENTE` / `ESTUDIANTE`).
- Verificación de **membresía** al curso antes de leer o escribir actividades y entregas.
- El docente solo puede calificar dentro de sus cursos.
- El estudiante no recibe las respuestas correctas hasta que la actividad está calificada.

### 7.3 Infraestructura

- Bucket con `BlockPublicAcls`, `BlockPublicPolicy`, `IgnorePublicAcls` y `RestrictPublicBuckets`.
- CloudFront accede mediante OAC y una política que solo permite `s3:GetObject` desde esa distribución.
- Rol de la Lambda limitado a `dynamodb:GetItem`, `PutItem`, `UpdateItem` y `Query` sobre `plataforma`.
- Sin credenciales en el repositorio; `.gitignore` excluye `parametros.json` y artefactos.

### 7.4 Riesgos aceptados

| Riesgo | Mitigación futura |
|---|---|
| CORS abierto (`*`) | Restringir al dominio de CloudFront |
| Token en `localStorage` | Cookies `HttpOnly` + SameSite |
| Sin límite de intentos de login | AWS WAF o rate limiting |
| Secreto en DynamoDB | Secrets Manager + rotación |

---

## 8. Observabilidad

- **Logs:** `/aws/lambda/aula-cloud-api` con cada invocación.
- **Métricas:** invocaciones, errores, duración y throttles.
- **Dashboard:** `aula-cloud` con las métricas de la función y de la API.
- **Alarma sugerida:** errores > 0 en 5 minutos.

![Dashboard de CloudWatch](evidencias/cloudwatch.png)

En producción se agregaría trazas con X-Ray y métricas de negocio (entregas por hora, tasa de calificación).

---

## 9. Costos

| Servicio | Supuesto | Mensual |
|---|---|---|
| S3 | 1 GB y 10 000 requests | US$0.03 |
| CloudFront | 10 GB | US$0.00 |
| Lambda | 20 000 invocaciones | US$0.00 |
| API Gateway | 20 000 requests | US$0.02 |
| DynamoDB | 1 GB on-demand | US$0.05 |
| CloudWatch | logs | US$0.10 |
| EC2 | 20 h/mes | US$0.25 |
| EBS | 8 GB | US$0.64 |
| **Total** | | **≈ US$1.10** |

![Estimación en AWS Pricing Calculator](evidencias/pricing.png)

**Comparación:** un servidor tradicional con base de datos relacional encendido 24/7 cuesta ≈US$18/mes. El enfoque serverless reduce el costo cerca de 90 % para este volumen.

---

## 10. Infraestructura como código

`infra/template.yaml` declara 16 recursos: tabla DynamoDB, bucket del frontend, OAC, distribución CloudFront, política del bucket, VPC, subred, internet gateway, attachment, tabla de rutas, ruta, asociación, security group, instancia EC2, HTTP API y función Lambda con su rol.

```powershell
aws cloudformation package --template-file infra\template.yaml --s3-bucket $ARTEFACTOS --output-template-file infra\packaged.yaml
aws cloudformation deploy --template-file infra\packaged.yaml --stack-name aula-cloud --capabilities CAPABILITY_IAM CAPABILITY_AUTO_EXPAND --parameter-overrides file://infra/parametros.json
```

Ventajas: reconstrucción completa en ~20 minutos, sin pasos manuales, y parámetros para la IP de SSH y el tipo de instancia.

---

## 11. Pruebas

| Prueba | Resultado esperado | Evidencia |
|---|---|---|
| Registro de docente | 201 + token | `evidencias/registro.png` |
| Registro con correo repetido | 409 | `evidencias/error-409.png` |
| Login incorrecto | 401 | `evidencias/error-401.png` |
| Estudiante se une con código inválido | 404 | — |
| Quiz con 2 correctas de 2 | Nota = puntaje máximo | `evidencias/quiz-calificado.png` |
| Entrega duplicada | 409 | — |
| Docente califica tarea | Nota y feedback visibles | `evidencias/calificacion.png` |
| Acceso a curso ajeno | 403 | — |

---

## 12. Conclusiones y aprendizajes

[COMPLETAR con 4–6 párrafos. Guía:]

- **Serverless:** [qué se aprendió sobre latencia, costos y límites].
- **Modelado:** [por qué la tabla única simplificó el proyecto y qué se sacrificó].
- **Seguridad:** [dificultad de implementar autenticación propia y por qué Cognito sería la siguiente iteración].
- **IaC:** [qué cambió al poder reconstruir todo con dos comandos].
- **Trabajo en equipo:** [división y aprendizajes].
- **Qué haríamos distinto:** [adjuntos, notificaciones, pruebas automatizadas, CI/CD].

---

## 13. Referencias (APA 7)

- Amazon Web Services. (2026). *Amazon S3 User Guide*. https://docs.aws.amazon.com/s3/
- Amazon Web Services. (2026). *Amazon CloudFront Developer Guide*. https://docs.aws.amazon.com/cloudfront/
- Amazon Web Services. (2026). *AWS Lambda Developer Guide*. https://docs.aws.amazon.com/lambda/
- Amazon Web Services. (2026). *Amazon DynamoDB Developer Guide*. https://docs.aws.amazon.com/dynamodb/
- Amazon Web Services. (2026). *AWS CloudFormation User Guide*. https://docs.aws.amazon.com/cloudformation/
- Amazon Web Services. (2026). *AWS Well-Architected Framework*. https://docs.aws.amazon.com/wellarchitected/
- Python Software Foundation. (2026). *hashlib — Secure hashes and message digests*. https://docs.python.org/3/library/hashlib.html
