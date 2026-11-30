# Aula Cloud — Plataforma educativa serverless sobre AWS

**Curso:** Cloud Computing
**Docente:** Juan Pablo Arango
**Integrantes:** Daniela Vela Velasquez, Andrés David Ocampo, Nelson Alcides Puerta
**Universidad de Antioquia — 2026**
**Repositorio:** https://github.com/Neltrin22/aula-cloud.git
**Video:** https://youtu.be/pZSYP12pOKQ
**Sitio:** https://dp23rws7107ke.cloudfront.net/#/login

---

## 1. Resumen ejecutivo

**Aula Cloud** es una plataforma web académica diseñada y desplegada íntegramente sobre servicios administrados de Amazon Web Services (AWS). Permite que los docentes creen cursos, diseñen evaluaciones interactivas (quizzes autocalificables y tareas abiertas) y retroalimenten entregas, mientras los estudiantes se inscriben mediante códigos únicos, responden en tiempo real y visualizan su progreso académico.

El frontend es una aplicación de una sola página (SPA) moderna con soporte para modo claro/oscuro e indicadores KPI en JavaScript puro, alojada en un bucket **Amazon S3** privado y distribuida globalmente mediante **Amazon CloudFront** con *Origin Access Control* (OAC) sobre HTTPS. El backend serverless está implementado en una función **AWS Lambda** (Python 3.12 sobre arquitectura Graviton `arm64`) expuesta a través de **API Gateway HTTP API**, persistiendo toda la información en una única tabla **Amazon DynamoDB** bajo el patrón *single-table design*. Adicionalmente, incorpora el componente de Infraestructura como Servicio (IaaS) mediante una red **Amazon VPC** con subred pública, *Internet Gateway* y una instancia **Amazon EC2** endurecida con IMDSv2 y almacenamiento EBS `gp3` cifrado.

Toda la solución —**19 recursos en total**, incluyendo observabilidad automatizada en CloudWatch (grupo de logs con retención, alarma de errores y dashboard)— está definida como código en [infra/template.yaml](../infra/template.yaml) y se despliega de extremo a extremo con un único script (`deploy.ps1`), manteniendo un costo estimado de **≈ US\$1.10/mes**.

---

## 2. Problema y alcance

### 2.1 Contexto

En numerosos cursos universitarios y talleres prácticos de ingeniería, la aplicación de evaluaciones cortas (quizzes diagnósticos, controles de lectura y ejercicios abiertos) suele gestionarse mediante formularios desconectados, envíos por correo electrónico y consolidación manual en hojas de cálculo. Este flujo fragmentado dificulta la retroalimentación inmediata al estudiante, dispersa el historial de calificaciones y consume tiempo operativo del docente. Por otro lado, desplegar plataformas LMS tradicionales sobre servidores dedicados encendidos 24/7 resulta desproporcionado en costos y mantenimiento cuando el tráfico se concentra únicamente en ventanas específicas de clase o entrega. **Aula Cloud** resuelve esta necesidad mediante una arquitectura *serverless* que escala a cero cuando no hay actividad y responde en milisegundos durante los picos de evaluación.

### 2.2 Alcance

Incluye:

- Registro e inicio de sesión diferenciados para **Docente** y **Estudiante**, con interfaz adaptable (modo claro/oscuro).
- Creación de cursos con generación automática de código de invitación de 6 caracteres sin ambigüedad visual.
- Inscripción inmediata de estudiantes mediante código.
- Actividades tipo **quiz interactivo** (opción múltiple, verdadero/falso y respuesta abierta) con barra de progreso en vivo y **tarea abierta**.
- Calificación automática instantánea de preguntas cerradas, anillo porcentual de desempeño y calificación manual con retroalimentación formativa.
- Paneles de métricas (KPIs de entregas y promedio grupal para el docente; barra de avance y alertas de vencimiento para el estudiante).
- Endpoint de verificación de salud y latencia en tiempo real (`GET /health`).

No incluye (fuera de alcance para esta iteración):

- Recuperación de contraseña por correo electrónico (SES/Cognito).
- Carga de archivos binarios adjuntos en entregas.
- Notificaciones push o por correo electrónico.
- Co-docencia (múltiples docentes administradores en un mismo curso).

---

## 3. Arquitectura

![Diagrama de arquitectura](arquitectura.png)

```mermaid
flowchart LR
  U["Docente / Estudiante (Navegador)"] -->|HTTPS| CF["CloudFront (*.cloudfront.net)"]
  CF -->|OAC SigV4| S3["S3 Bucket Privado (SPA HTML/CSS/JS)"]
  U -->|fetch JSON + Bearer| APIGW["API Gateway HTTP API (CORS CloudFront)"]
  APIGW -->|Evento HTTP v2| L["Lambda Python 3.12 (arm64)"]
  L -->|Get / Put / Update / Query| DDB["DynamoDB 'plataforma' (On-Demand + SSE)"]
  L -.->|Logs JSON 14d + Métricas| CW["CloudWatch (Dashboard + Alarma)"]
  IAM["Rol IAM Mínimo Privilegio"] -.->|4 acciones sobre ARN| L

  subgraph VPC["VPC 10.0.0.0/16 · Subred Pública 10.0.1.0/24 · IGW"]
    EC2["EC2 t3.micro (AL2023 · IMDSv2 · EBS gp3 SSE)"]
  end
```

### 3.1 Componentes

| Capa | Servicio AWS | Función en la solución |
|---|---|---|
| Presentación y Red | S3 + CloudFront (OAC) | Aloja la SPA en privado y la distribuye por HTTPS con caché en el borde |
| Puerta de enlace API | API Gateway (HTTP API) | Enruta peticiones `/{proxy+}` y `/`, valida preflight CORS hacia CloudFront |
| Cómputo Serverless | AWS Lambda (`arm64`) | Ejecuta autenticación, reglas académicas, autocalificación y logs JSON |
| Persistencia | DynamoDB On-Demand | Almacena usuarios, cursos, actividades y entregas en una sola tabla cifrada |
| Red e IaaS | VPC + Subred pública + IGW + EC2 | Aísla la red y aloja el nodo `t3.micro` de evidencia IaaS con Apache |
| Seguridad | AWS IAM | Rol de ejecución restringido a 4 operaciones puntuales sobre la tabla |
| Observabilidad | Amazon CloudWatch | Grupo de logs (retención 14 días), alarma de errores y dashboard unificado |

### 3.2 Flujo de datos de extremo a extremo

1. El usuario accede por HTTPS al dominio de CloudFront, el cual obtiene los activos estáticos desde S3 firmando la solicitud con **OAC (SigV4)**.
2. Al iniciar sesión (`POST /auth/login`) o registrarse (`POST /auth/register`), la función Lambda verifica las credenciales con **scrypt** y emite un token firmado con **HMAC-SHA256**.
3. En cada operación posterior (crear curso, publicar quiz, enviar entrega o calificar), el cliente adjunta `Authorization: Bearer <token>`.
4. API Gateway valida CORS y entrega el evento a Lambda, que comprueba firma y vigencia del token, verifica rol y membresía en DynamoDB, ejecuta la lógica de negocio y registra un evento JSON estructurado en CloudWatch Logs con latencia en milisegundos.
5. DynamoDB persiste o consulta los ítems por clave primaria compuesta (`pk`, `sk`) y el frontend actualiza dinámicamente las vistas y KPIs sin recargar el navegador.

### 3.3 Decisiones de diseño

| Decisión | Alternativa evaluada | Justificación técnica y económica |
|---|---|---|
| Monolito modular en una Lambda | Una Lambda por ruta | Reduce arranques en frío (*cold starts*), simplifica políticas IAM y facilita trazabilidad |
| Diseño *single-table* en DynamoDB | Múltiples tablas o RDS | Cero costo en reposo, latencia de un dígito en milisegundos y consultas resueltas sin joins ni GSI |
| Token HMAC-SHA256 + `scrypt` nativo | Amazon Cognito / librerías C | Sin dependencias externas en el paquete ZIP y control transparente del flujo académico de roles |
| SPA en Vanilla JS + CSS Variables | React / Angular | Despliegue directo sin transpilación pesada, carga instantánea y soporte nativo de tema oscuro |
| CloudFront + OAC | Bucket S3 público | Cumple buenas prácticas de seguridad (bloqueo público total en S3 y cifrado TLS en tránsito) |
| Lambda fuera de la VPC | Lambda dentro de subred privada | DynamoDB se consume por el backbone de AWS vía IAM sin requerir NAT Gateway (ahorro de ≈ US\$32/mes) |

---

## 4. Modelo de datos

Diseño **single-table** sobre la tabla `plataforma` con clave de partición `pk` (HASH) y clave de ordenamiento `sk` (RANGE):

| `pk` | `sk` | Atributos principales | Patrón de acceso |
|---|---|---|---|
| `USER#<correo>` | `PROFILE` | `id`, `nombre`, `rol`, `hash`, `sal`, `creado_en` | Login y perfil por correo (`GetItem`) |
| `USER#<id>` | `COURSE#<curso>` | `rol`, `nombre_curso`, `codigo`, `unido_en` | Listar cursos de un usuario (`Query begins_with COURSE#`) |
| `COURSE#<curso>` | `META` | `nombre`, `codigo`, `docente_id`, `docente_nombre` | Obtener metadatos del curso (`GetItem`) |
| `COURSE#<curso>` | `ACT#<actividad>` | `titulo`, `tipo`, `puntaje_max`, `preguntas`, `fecha_limite` | Listar actividades de un curso (`Query begins_with ACT#`) |
| `ACT#<actividad>` | `SUB#<estudiante>` | `respuestas`, `texto`, `estado`, `nota`, `feedback` | Consultar entregas por actividad (`Query`) o por alumno (`GetItem`) |
| `CODE#<código>` | `COURSE` | `curso_id`, `creado_en` | Resolver inscripción por código de 6 caracteres (`GetItem`) |
| `CONFIG` | `JWT` | `valor` | Secreto HMAC autogenerado con escritura condicional atómica |

![Ítems en DynamoDB](evidencias/08-dynamodb-items.png)

---

## 5. Especificación de la API

| Método | Ruta | Autorización | Descripción |
|---|---|---|---|
| `GET` | `/health` (y `/`) | Pública | Estado operativo del servicio y región |
| `POST` | `/auth/register` | Pública | Registro de docente o estudiante + emisión de token |
| `POST` | `/auth/login` | Pública | Autenticación de credenciales |
| `GET` | `/auth/me` | Token válido | Perfil de la sesión activa |
| `GET` | `/cursos` | Token válido | Cursos asociados al usuario |
| `POST` | `/cursos` | Rol `DOCENTE` | Crea curso y reserva código único en DynamoDB |
| `POST` | `/cursos/unirse` | Rol `ESTUDIANTE` | Vincula al estudiante mediante código de invitación |
| `GET` | `/cursos/{id}` | Miembro del curso | Detalle del curso, actividades y estado de entrega propia |
| `POST` | `/cursos/{id}/actividades` | Docente del curso | Publica quiz interactivo o tarea abierta |
| `GET` | `/cursos/{id}/actividades/{aid}` | Miembro del curso | Enunciado (oculta respuestas correctas antes de calificar) o entregas |
| `POST` | `/cursos/{id}/actividades/{aid}/entregas` | Estudiante del curso | Registra entrega única y autocalifica preguntas cerradas |
| `POST` | `/cursos/{id}/actividades/{aid}/calificar` | Docente del curso | Asigna o actualiza nota y retroalimentación |

---

## 6. Servicios utilizados y justificación

| Servicio | Configuración aplicada | Justificación |
|---|---|---|
| **Amazon S3** | Bucket privado, `BucketOwnerEnforced`, cifrado `AES256` | Almacenamiento durable y económico para activos estáticos |
| **Amazon CloudFront** | OAC SigV4, HTTP/2 y HTTP/3, redirección HTTPS, `PriceClass_100` | Provee dominio TLS gratuito, baja latencia y protege el bucket origen |
| **Amazon API Gateway** | HTTP API v2, CORS restringido al dominio de CloudFront | Menor costo (≈70 % más económico que REST API) y menor latencia |
| **AWS Lambda** | Python 3.12, 512 MB RAM, arquitectura `arm64` (Graviton2) | Cobro exacto por milisegundo ejecutado y mejor relación precio/rendimiento |
| **Amazon DynamoDB** | Capacidad `PAY_PER_REQUEST` (On-Demand), cifrado SSE habilitado | Escalado instantáneo sin aprovisionar capacidad ociosa |
| **Amazon VPC** | CIDR `10.0.0.0/16`, subred pública `10.0.1.0/24`, IGW y tabla de rutas | Aislamiento de red y control explícito de tráfico hacia el componente IaaS |
| **Amazon EC2** | `t3.micro`, Amazon Linux 2023, **IMDSv2 obligatorio**, EBS `gp3` cifrado | Evidencia práctica de IaaS endurecida bajo estándares de seguridad Cloud |
| **AWS IAM** | Política acotada a `GetItem`, `PutItem`, `UpdateItem`, `Query` | Aplicación estricta del principio de menor privilegio |
| **Amazon CloudWatch** | LogGroup (14 días), métrica/alarma `Errors > 0` y Dashboard 4 paneles | Visibilidad operativa completa sin sobrecostos por retención indefinida |

---

## 7. Buenas prácticas de seguridad

### 7.1 Seguridad de aplicación y datos
- **Derivación criptográfica de contraseñas:** Uso de `hashlib.scrypt` (`n=2^14, r=8, p=1`) con sal aleatoria de 16 bytes por usuario y validación en tiempo constante (`hmac.compare_digest`).
- ** Integridad de sesión:** Tokens firmados con HMAC-SHA256 y vigencia de 12 horas.
- **Control de acceso basado en rol y pertenencia:** Validación en servidor en cada endpoint; los estudiantes nunca reciben el atributo `correcta` de las preguntas antes de que la entrega esté calificada.
- **Protección contra inyección XSS y abusos de payload:** Escapado sistemático de HTML en el frontend y límites estrictos de longitud en todos los campos del backend.

### 7.2 Seguridad de infraestructura y red
- **Almacenamiento privado:** Los cuatro bloqueos públicos de S3 están activos; únicamente la distribución CloudFront de la pila puede leer objetos mediante condición `AWS:SourceArn`.
- **CORS restringido:** Tanto API Gateway como las cabeceras de respuesta de Lambda restringen el origen permitido al dominio HTTPS de CloudFront generado por la pila.
- **Endurecimiento IaaS:** La instancia EC2 exige tokens de sesión para metadatos (**IMDSv2**, mitigando ataques SSRF), cifra su volumen EBS `gp3` en reposo y restringe el puerto 22 (SSH) exclusivamente al CIDR definido por parámetro (o lo omite por completo si se deja vacío).
- **Higiene de secretos:** Ninguna credencial vive en el código fuente; `.gitignore` bloquea llaves, artefactos empaquetados y parámetros locales.

---

## 8. Observabilidad y monitoreo

La observabilidad está declarada directamente en la plantilla IaC ([infra/template.yaml](../infra/template.yaml)):

1. **Logs estructurados con retención controlada (`GrupoLogsApi`):** Cada petición procesada por `lambda_handler` emite un registro JSON con `nivel`, `metodo`, `ruta`, `status`, `duracion_ms` y `request_id` hacia `/aws/lambda/aula-cloud-api-logs`, configurado con retención automática de **14 días**.
2. **Alarma proactiva (`AlarmaErroresApi`):** Evalúa la métrica `Errors` de Lambda cada 5 minutos y cambia a estado `ALARM` ante cualquier fallo de ejecución (`Errors > 0`).
3. **Tablero centralizado (`DashboardObservabilidad`):** Consolida en 4 gráficas temporales las invocaciones/errores/throttles de Lambda, latencia promedio y máxima, códigos `4xx`/`5xx` en API Gateway y latencia por operación en DynamoDB.

![Dashboard y logs en CloudWatch](evidencias/11-cloudwatch.png)

---

## 9. Estimación y eficiencia de costos

| Servicio | Supuesto de uso académico mensual | Costo estimado (USD) |
|---|---|---|
| Amazon S3 | < 1 GB almacenado, 10 000 lecturas GET | US\$0.03 |
| Amazon CloudFront | 10 GB de transferencia HTTPS (capa gratuita permanente) | US\$0.00 |
| AWS Lambda (`arm64`) | 20 000 invocaciones de 512 MB @ 120 ms | US\$0.00 |
| API Gateway HTTP API | 20 000 solicitudes HTTP | US\$0.02 |
| Amazon DynamoDB | < 1 GB On-Demand + lecturas/escrituras puntuales | US\$0.05 |
| Amazon CloudWatch | Logs JSON con expiración a 14 días + 1 dashboard + 1 alarma | US\$0.10 |
| Amazon EC2 (`t3.micro`) | Encendida ~20 horas/mes para pruebas y sustentación (apagada el resto) | US\$0.25 |
| Amazon EBS (`gp3`) | Volumen raíz cifrado de 8 GB | US\$0.64 |
| **Total mensual estimado** | | **≈ US\$1.09 / mes** |

![Estimación mensual en AWS Pricing Calculator](evidencias/12-pricing-calculator.png)

**Análisis de eficiencia:** Mantener una arquitectura equivalente basada en instancias EC2 + RDS encendidas 24/7 más un NAT Gateway superaría los **US\$45–50/mes**. La combinación de servicios *serverless* por consumo, arquitectura `arm64`, retención acotada de logs y apagado programado de la instancia demostrativa reduce el gasto en más de un **95 %**, complementado con alertas tempranas en **AWS Budgets**.

---

## 10. Infraestructura como Código (IaC)

La plantilla [infra/template.yaml](../infra/template.yaml) define **19 recursos** mediante CloudFormation y la transformación `AWS::Serverless-2016-10-31`:
- **Datos (1):** `TablaPlataforma` (DynamoDB).
- **Frontend y CDN (4):** `BucketFrontend`, `ControlAccesoOrigen`, `Distribucion`, `PoliticaBucketFrontend`.
- **Red e IaaS (9):** `Vpc`, `SubredPublica`, `PuertaEnlace`, `ConexionPuertaEnlace`, `TablaRutas`, `RutaInternet`, `AsociacionRuta`, `GrupoSeguridad`, `Instancia`.
- **Backend y Observabilidad (5):** `GrupoLogsApi`, `Api`, `FuncionApi` (+ rol IAM mínimo privilegio), `AlarmaErroresApi`, `DashboardObservabilidad`.

El script [deploy.ps1](../deploy.ps1) automatiza el empaquetado SAM, despliegue del stack, inyección del `ApiUrl` en el frontend, sincronización con S3 e invalidación de caché en CloudFront en una sola ejecución:

```powershell
.\deploy.ps1
```

---

## 11. Matriz de pruebas y evidencias

| Caso de prueba | Resultado verificado | Captura de evidencia |
|---|---|---|
| Acceso, modo claro/oscuro y registro | `201 Created` + token y redirección al panel | `evidencias/01-login.png` |
| Creación de curso por docente | Curso listado con acento visual y código de 6 caracteres | `evidencias/02-panel-docente.png` / `03-curso-codigo.png` |
| Diseño y publicación de quiz interactivo | Validación de opciones y publicación `201 Created` | `evidencias/04-editor-quiz.png` |
| Inscripción de estudiante y avance | KPIs de progreso del curso actualizados | `evidencias/05-panel-estudiante.png` |
| Envío de quiz con calificación automática | Cálculo exacto de nota, anillo porcentual y revisión | `evidencias/06-quiz-calificado.png` |
| Calificación manual de tarea abierta | Actualización en DynamoDB + KPIs grupales del docente | `evidencias/07-calificacion-manual.png` |
| Persistencia *single-table* en consola | Ítems `USER#`, `COURSE#`, `ACT#`, `SUB#` en `plataforma` | `evidencias/08-dynamodb-items.png` |
| Distribución privada CloudFront + S3 | Bucket con bloqueo público y OAC activo | `evidencias/09-cloudfront-s3.png` |
| Infraestructura VPC + nodo EC2 | Subred pública + página de estado IaaS con IMDSv2 | `evidencias/10-ec2-vpc.png` |
| Monitoreo en CloudWatch | Logs JSON por petición, alarma y dashboard de 4 paneles | `evidencias/11-cloudwatch.png` |
| Presupuesto y calculadora de costos | Estimación mensual en AWS Pricing Calculator | `evidencias/12-pricing-calculator.png` |

---

## 12. Conclusiones y aprendizajes

La construcción e integración de **Aula Cloud** permitió contrastar en la práctica los paradigmas de Infraestructura como Servicio (IaaS) frente a arquitecturas *serverless* modernas. Mientras el aprovisionamiento de la instancia EC2 exigió definir explícitamente direccionamiento CIDR, subred pública, *Internet Gateway*, tablas de ruteo, grupos de seguridad y endurecimiento del sistema operativo (IMDSv2 y servicio HTTP), la capa *serverless* (CloudFront, API Gateway, Lambda y DynamoDB) delegó la alta disponibilidad, la tolerancia a fallos multi-AZ y el escalado elástico directamente al proveedor de nube, permitiendo concentrar el esfuerzo de ingeniería en las reglas de negocio educativas y la experiencia de usuario.

En la capa de persistencia, el modelado *single-table* en DynamoDB demostró que diseñar las claves `pk` y `sk` a partir de los patrones de acceso reales de la aplicación elimina la necesidad de índices secundarios globales (GSI) y motores relacionales costosos. Mediante prefijos jerárquicos (`USER#`, `COURSE#`, `ACT#`, `SUB#`, `CODE#`) y escrituras condicionales (`attribute_not_exists`), se garantizaron invariantes críticas como la unicidad de correos electrónicos, códigos de invitación sin colisiones y entregas únicas por estudiante con tiempos de respuesta de pocos milisegundos.

Desde la perspectiva de seguridad, implementar el flujo completo permitió aplicar defensa en profundidad en cada capa: bloqueo total de lectura pública en S3 utilizando *Origin Access Control* (OAC) con firma SigV4 desde CloudFront, políticas IAM de mínimo privilegio limitadas exclusivamente a cuatro operaciones sobre el ARN exacto de la tabla, restricción de CORS al dominio de distribución, almacenamiento seguro de contraseñas con `scrypt` y ocultamiento en servidor de las respuestas correctas antes de finalizar la evaluación.

Asimismo, declarar los **19 recursos** —incluyendo observabilidad con retención de logs, alarmas y tableros en CloudWatch— en una plantilla reproducible de CloudFormation/SAM evidenció el valor real de la Infraestructura como Código: cualquier entorno puede recrearse o auditarse en minutos sin desviaciones manuales (*configuration drift*) y eliminarse limpiamente al concluir el ciclo académico para evitar cargos residuales.

Finalmente, como trabajo futuro para evolucionar la plataforma hacia un entorno institucional a gran escala, se identifican cuatro líneas claras: integrar **Amazon Cognito** y **Amazon SES** para recuperación de contraseñas y notificaciones por correo, incorporar carga directa de archivos adjuntos mediante *Presigned URLs* de S3, añadir protección perimetral con **AWS WAF** frente a intentos automatizados de fuerza bruta, e implementar un pipeline de CI/CD con **GitHub Actions** y roles OIDC federados.

---

## 13. Referencias (APA 7)

- Amazon Web Services. (2026). *Amazon CloudFront Developer Guide*. https://docs.aws.amazon.com/cloudfront/
- Amazon Web Services. (2026). *Amazon DynamoDB Developer Guide*. https://docs.aws.amazon.com/dynamodb/
- Amazon Web Services. (2026). *Amazon S3 User Guide*. https://docs.aws.amazon.com/s3/
- Amazon Web Services. (2026). *AWS CloudFormation & Serverless Application Model (SAM) Developer Guide*. https://docs.aws.amazon.com/serverless-application-model/
- Amazon Web Services. (2026). *AWS Lambda Developer Guide*. https://docs.aws.amazon.com/lambda/
- Amazon Web Services. (2026). *AWS Well-Architected Framework*. https://docs.aws.amazon.com/wellarchitected/
- Python Software Foundation. (2026). *hashlib — Secure hashes and message digests (Python 3.12)*. https://docs.python.org/3/library/hashlib.html
