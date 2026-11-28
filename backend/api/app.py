"""API de la plataforma educativa "Aula Cloud".

Una sola función Lambda enruta todas las peticiones HTTP de la aplicación.

Recursos:
  - Autenticación con correo y contraseña (scrypt) y token firmado con HMAC.
  - Docentes: crean cursos y actividades, califican entregas.
  - Estudiantes: se inscriben con un código, resuelven actividades y ven su nota.

Tabla DynamoDB (una sola tabla):
  USER#<correo>   / PROFILE                 perfil del usuario
  USER#<id>       / COURSE#<curso>          membresía (DOCENTE o ESTUDIANTE)
  COURSE#<curso>  / META                    datos del curso
  COURSE#<curso>  / ACT#<actividad>         actividad
  ACT#<actividad> / SUB#<estudiante>        entrega
  CODE#<codigo>   / COURSE                  índice del código de invitación
  CONFIG          / JWT                     secreto para firmar tokens
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import traceback
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import boto3
from boto3.dynamodb.conditions import Key

TABLA = os.environ["TABLA"]
ORIGEN = os.environ.get("ORIGEN", "*")
HORAS_TOKEN = 12
ALFABETO_CODIGO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

tabla = boto3.resource("dynamodb").Table(TABLA)

CABECERAS_BASE = {
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "OPTIONS,GET,POST",
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
}

_ORIGEN_ACTUAL = ORIGEN

PATRON_CORREO = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ErrorApi(Exception):
    """Error controlado que se devuelve al cliente con su código HTTP."""

    def __init__(self, codigo, mensaje):
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje


# ----------------------------------------------------------------------
# Utilidades generales
# ----------------------------------------------------------------------
def _resolver_origen(event):
    if ORIGEN == "*":
        return "*"
    cabeceras = event.get("headers") or {}
    recibido = ""
    for clave, valor in cabeceras.items():
        if clave.lower() == "origin":
            recibido = (valor or "").strip()
            break
    if recibido and (
        recibido == ORIGEN
        or recibido.startswith("http://localhost:")
        or recibido.startswith("http://127.0.0.1:")
    ):
        return recibido
    return ORIGEN


def _cabeceras_respuesta():
    cabeceras = dict(CABECERAS_BASE)
    cabeceras["Access-Control-Allow-Origin"] = _ORIGEN_ACTUAL
    if _ORIGEN_ACTUAL != "*":
        cabeceras["Vary"] = "Origin"
    return cabeceras


def responder(codigo, cuerpo):
    return {
        "statusCode": codigo,
        "headers": _cabeceras_respuesta(),
        "body": json.dumps(_normalizar(cuerpo), ensure_ascii=False),
    }


def _normalizar(valor):
    """Convierte Decimal (DynamoDB) a float para poder serializar a JSON."""
    if isinstance(valor, Decimal):
        return float(valor)
    if isinstance(valor, dict):
        return {clave: _normalizar(v) for clave, v in valor.items()}
    if isinstance(valor, list):
        return [_normalizar(v) for v in valor]
    return valor


def ahora_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def nuevo_id():
    return uuid.uuid4().hex[:12]


def nuevo_codigo():
    return "".join(secrets.choice(ALFABETO_CODIGO) for _ in range(6))


def leer_cuerpo(event):
    crudo = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        crudo = base64.b64decode(crudo).decode("utf-8")
    try:
        return json.loads(crudo)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise ErrorApi(400, "El cuerpo de la petición no es JSON válido.")


def exigir_texto(valor, campo, minimo=1, maximo=200):
    texto = str(valor or "").strip()
    if len(texto) < minimo:
        raise ErrorApi(400, f"El campo '{campo}' debe tener al menos {minimo} caracteres.")
    if len(texto) > maximo:
        raise ErrorApi(400, f"El campo '{campo}' no puede superar {maximo} caracteres.")
    return texto


def obtener(pk, sk):
    return tabla.get_item(Key={"pk": pk, "sk": sk}).get("Item")


def consultar(pk, prefijo):
    items = []
    argumentos = {
        "KeyConditionExpression": Key("pk").eq(pk) & Key("sk").begins_with(prefijo)
    }
    while True:
        respuesta = tabla.query(**argumentos)
        items.extend(respuesta.get("Items", []))
        siguiente = respuesta.get("LastEvaluatedKey")
        if not siguiente:
            break
        argumentos["ExclusiveStartKey"] = siguiente
    return items


def a_datetime(texto):
    fecha = datetime.fromisoformat(str(texto).replace("Z", "+00:00"))
    if fecha.tzinfo is None:
        fecha = fecha.replace(tzinfo=timezone.utc)
    return fecha


# ----------------------------------------------------------------------
# Contraseñas y tokens
# ----------------------------------------------------------------------
def hashear_password(password, sal_hex=None):
    sal = bytes.fromhex(sal_hex) if sal_hex else os.urandom(16)
    derivada = hashlib.scrypt(
        password.encode("utf-8"), salt=sal, n=2 ** 14, r=8, p=1, dklen=32
    )
    return derivada.hex(), sal.hex()


def password_correcta(password, sal_hex, esperado):
    derivada, _ = hashear_password(password, sal_hex)
    return hmac.compare_digest(derivada, esperado)


_SECRETO = None


def secreto_token():
    """Secreto HMAC guardado en DynamoDB; se genera la primera vez."""
    global _SECRETO
    if _SECRETO:
        return _SECRETO

    item = obtener("CONFIG", "JWT")
    if not item:
        candidato = secrets.token_urlsafe(48)
        try:
            tabla.put_item(
                Item={"pk": "CONFIG", "sk": "JWT", "valor": candidato},
                ConditionExpression="attribute_not_exists(pk)",
            )
            item = {"valor": candidato}
        except tabla.meta.client.exceptions.ConditionalCheckFailedException:
            item = obtener("CONFIG", "JWT")

    _SECRETO = item["valor"]
    return _SECRETO


def _b64(datos):
    return base64.urlsafe_b64encode(datos).rstrip(b"=").decode("ascii")


def firmar_token(payload):
    cuerpo = _b64(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    firma = hmac.new(secreto_token().encode("utf-8"), cuerpo.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{cuerpo}.{firma}"


def verificar_token(token):
    try:
        cuerpo, firma = token.split(".")
    except ValueError:
        return None

    esperada = hmac.new(
        secreto_token().encode("utf-8"), cuerpo.encode("ascii"), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(firma, esperada):
        return None

    try:
        relleno = "=" * (-len(cuerpo) % 4)
        payload = json.loads(base64.urlsafe_b64decode(cuerpo + relleno))
    except (ValueError, json.JSONDecodeError):
        return None

    if float(payload.get("exp", 0)) < time.time():
        return None

    return payload


def sesion(event):
    cabeceras = event.get("headers") or {}
    autorizacion = ""
    for clave, valor in cabeceras.items():
        if clave.lower() == "authorization":
            autorizacion = valor or ""
            break

    prefijo = "bearer "
    token = autorizacion[len(prefijo):].strip() if autorizacion.lower().startswith(prefijo) else ""
    payload = verificar_token(token) if token else None

    if not payload:
        raise ErrorApi(401, "Tu sesión expiró. Vuelve a iniciar sesión.")

    return payload


def membresia(usuario_id, curso_id):
    item = obtener(f"USER#{usuario_id}", f"COURSE#{curso_id}")
    if not item:
        raise ErrorApi(403, "No tienes acceso a este curso.")
    return item


def curso_por_id(curso_id):
    curso = obtener(f"COURSE#{curso_id}", "META")
    if not curso:
        raise ErrorApi(404, "El curso no existe.")
    return curso


def actividad_por_id(curso_id, actividad_id):
    actividad = obtener(f"COURSE#{curso_id}", f"ACT#{actividad_id}")
    if not actividad:
        raise ErrorApi(404, "La actividad no existe.")
    return actividad


# ----------------------------------------------------------------------
# Autenticación
# ----------------------------------------------------------------------
def registrar(event):
    datos = leer_cuerpo(event)

    nombre = exigir_texto(datos.get("nombre"), "nombre", 2, 80)
    correo = exigir_texto(datos.get("correo"), "correo", 5, 120).lower()
    password = str(datos.get("password") or "")
    rol = str(datos.get("rol") or "").upper()

    if not PATRON_CORREO.match(correo):
        raise ErrorApi(400, "El correo no tiene un formato válido.")
    if len(password) < 8:
        raise ErrorApi(400, "La contraseña debe tener al menos 8 caracteres.")
    if rol not in ("DOCENTE", "ESTUDIANTE"):
        raise ErrorApi(400, "El rol debe ser DOCENTE o ESTUDIANTE.")

    hash_password, sal = hashear_password(password)
    usuario_id = nuevo_id()

    try:
        tabla.put_item(
            Item={
                "pk": f"USER#{correo}",
                "sk": "PROFILE",
                "id": usuario_id,
                "nombre": nombre,
                "correo": correo,
                "rol": rol,
                "hash": hash_password,
                "sal": sal,
                "creado_en": ahora_iso(),
            },
            ConditionExpression="attribute_not_exists(pk)",
        )
    except tabla.meta.client.exceptions.ConditionalCheckFailedException:
        raise ErrorApi(409, "Ya existe una cuenta con ese correo.")

    token = firmar_token(
        {
            "sub": usuario_id,
            "correo": correo,
            "rol": rol,
            "nombre": nombre,
            "exp": time.time() + HORAS_TOKEN * 3600,
        }
    )

    return responder(
        201,
        {
            "token": token,
            "usuario": {"id": usuario_id, "nombre": nombre, "correo": correo, "rol": rol},
        },
    )


def iniciar_sesion(event):
    datos = leer_cuerpo(event)
    correo = str(datos.get("correo") or "").strip().lower()
    password = str(datos.get("password") or "")

    usuario = obtener(f"USER#{correo}", "PROFILE")
    if not usuario or not password_correcta(password, usuario["sal"], usuario["hash"]):
        raise ErrorApi(401, "Correo o contraseña incorrectos.")

    token = firmar_token(
        {
            "sub": usuario["id"],
            "correo": usuario["correo"],
            "rol": usuario["rol"],
            "nombre": usuario["nombre"],
            "exp": time.time() + HORAS_TOKEN * 3600,
        }
    )

    return responder(
        200,
        {
            "token": token,
            "usuario": {
                "id": usuario["id"],
                "nombre": usuario["nombre"],
                "correo": usuario["correo"],
                "rol": usuario["rol"],
            },
        },
    )


def mi_perfil(event):
    payload = sesion(event)
    usuario = obtener(f"USER#{payload['correo']}", "PROFILE")
    if not usuario:
        raise ErrorApi(401, "La cuenta ya no existe.")
    return responder(
        200,
        {
            "usuario": {
                "id": usuario["id"],
                "nombre": usuario["nombre"],
                "correo": usuario["correo"],
                "rol": usuario["rol"],
            }
        },
    )


# ----------------------------------------------------------------------
# Cursos
# ----------------------------------------------------------------------
def listar_cursos(event):
    payload = sesion(event)
    items = consultar(f"USER#{payload['sub']}", "COURSE#")

    cursos = [
        {
            "id": item["sk"].replace("COURSE#", ""),
            "nombre": item.get("nombre_curso"),
            "codigo": item.get("codigo"),
            "rol": item.get("rol"),
            "unido_en": item.get("unido_en"),
        }
        for item in items
    ]
    cursos.sort(key=lambda c: c.get("unido_en") or "", reverse=True)

    return responder(200, {"cursos": cursos})


def crear_curso(event):
    payload = sesion(event)
    if payload["rol"] != "DOCENTE":
        raise ErrorApi(403, "Solo los docentes pueden crear cursos.")

    datos = leer_cuerpo(event)
    nombre = exigir_texto(datos.get("nombre"), "nombre", 3, 80)

    curso_id = nuevo_id()

    codigo = None
    for _ in range(6):
        candidato = nuevo_codigo()
        try:
            tabla.put_item(
                Item={
                    "pk": f"CODE#{candidato}",
                    "sk": "COURSE",
                    "curso_id": curso_id,
                    "creado_en": ahora_iso(),
                },
                ConditionExpression="attribute_not_exists(pk)",
            )
            codigo = candidato
            break
        except tabla.meta.client.exceptions.ConditionalCheckFailedException:
            continue

    if not codigo:
        raise ErrorApi(500, "No se pudo generar el código del curso. Intenta de nuevo.")

    tabla.put_item(
        Item={
            "pk": f"COURSE#{curso_id}",
            "sk": "META",
            "id": curso_id,
            "nombre": nombre,
            "codigo": codigo,
            "docente_id": payload["sub"],
            "docente_nombre": payload["nombre"],
            "creado_en": ahora_iso(),
        }
    )

    tabla.put_item(
        Item={
            "pk": f"USER#{payload['sub']}",
            "sk": f"COURSE#{curso_id}",
            "rol": "DOCENTE",
            "nombre_curso": nombre,
            "codigo": codigo,
            "unido_en": ahora_iso(),
        }
    )

    return responder(
        201,
        {"curso": {"id": curso_id, "nombre": nombre, "codigo": codigo, "rol": "DOCENTE"}},
    )


def unirse_curso(event):
    payload = sesion(event)
    if payload["rol"] != "ESTUDIANTE":
        raise ErrorApi(403, "Solo los estudiantes pueden inscribirse con un código.")

    datos = leer_cuerpo(event)
    codigo = str(datos.get("codigo") or "").strip().upper()

    if not codigo:
        raise ErrorApi(400, "Escribe el código del curso.")

    indice = obtener(f"CODE#{codigo}", "COURSE")
    if not indice:
        raise ErrorApi(404, "El código no corresponde a ningún curso.")

    curso = curso_por_id(indice["curso_id"])
    existente = obtener(f"USER#{payload['sub']}", f"COURSE#{curso['id']}")

    if not existente:
        tabla.put_item(
            Item={
                "pk": f"USER#{payload['sub']}",
                "sk": f"COURSE#{curso['id']}",
                "rol": "ESTUDIANTE",
                "nombre_curso": curso["nombre"],
                "codigo": curso["codigo"],
                "unido_en": ahora_iso(),
            }
        )

    return responder(
        200,
        {
            "curso": {
                "id": curso["id"],
                "nombre": curso["nombre"],
                "codigo": curso["codigo"],
                "rol": "ESTUDIANTE",
            }
        },
    )


def detalle_curso(event, curso_id):
    payload = sesion(event)
    acceso = membresia(payload["sub"], curso_id)
    curso = curso_por_id(curso_id)

    actividades = consultar(f"COURSE#{curso_id}", "ACT#")
    actividades.sort(key=lambda a: a.get("creado_en") or "")

    salida = []
    for actividad in actividades:
        entrada = {
            "id": actividad["id"],
            "titulo": actividad.get("titulo"),
            "descripcion": actividad.get("descripcion"),
            "tipo": actividad.get("tipo"),
            "puntaje_max": actividad.get("puntaje_max"),
            "fecha_limite": actividad.get("fecha_limite"),
            "creado_en": actividad.get("creado_en"),
            "num_preguntas": len(actividad.get("preguntas") or []),
        }
        if acceso["rol"] == "ESTUDIANTE":
            entrega = obtener(f"ACT#{actividad['id']}", f"SUB#{payload['sub']}")
            if entrega:
                entrada["mi_entrega"] = {
                    "estado": entrega.get("estado"),
                    "nota": entrega.get("nota"),
                    "entregado_en": entrega.get("entregado_en"),
                }
        salida.append(entrada)

    return responder(
        200,
        {
            "curso": {
                "id": curso["id"],
                "nombre": curso["nombre"],
                "codigo": curso["codigo"],
                "docente_nombre": curso.get("docente_nombre"),
            },
            "rol": acceso["rol"],
            "actividades": salida,
        },
    )


# ----------------------------------------------------------------------
# Actividades
# ----------------------------------------------------------------------
def _validar_preguntas(tipo, preguntas):
    if tipo == "tarea":
        return []

    if not isinstance(preguntas, list) or not 1 <= len(preguntas) <= 30:
        raise ErrorApi(400, "Un quiz debe tener entre 1 y 30 preguntas.")

    limpias = []
    for indice, pregunta in enumerate(preguntas, start=1):
        if not isinstance(pregunta, dict):
            raise ErrorApi(400, f"La pregunta {indice} no es válida.")

        enunciado = exigir_texto(pregunta.get("enunciado"), f"pregunta {indice}", 3, 400)
        clase = str(pregunta.get("tipo") or "opcion").lower()

        if clase == "abierta":
            limpias.append({"enunciado": enunciado, "tipo": "abierta", "opciones": [], "correcta": None})
            continue

        if clase == "verdadero":
            try:
                correcta = int(pregunta.get("correcta", 1))
            except (TypeError, ValueError):
                correcta = 1
            limpias.append(
                {
                    "enunciado": enunciado,
                    "tipo": "verdadero",
                    "opciones": ["Verdadero", "Falso"],
                    "correcta": 0 if correcta == 0 else 1,
                }
            )
            continue

        if clase != "opcion":
            raise ErrorApi(400, f"La pregunta {indice} tiene un tipo desconocido.")

        opciones = [str(o).strip() for o in (pregunta.get("opciones") or []) if str(o).strip()]
        if not 2 <= len(opciones) <= 6:
            raise ErrorApi(400, f"La pregunta {indice} debe tener entre 2 y 6 opciones.")

        try:
            correcta = int(pregunta.get("correcta"))
        except (TypeError, ValueError):
            raise ErrorApi(400, f"La pregunta {indice} no tiene una respuesta correcta válida.")

        if not 0 <= correcta < len(opciones):
            raise ErrorApi(400, f"La respuesta correcta de la pregunta {indice} está fuera de rango.")

        limpias.append(
            {"enunciado": enunciado, "tipo": "opcion", "opciones": opciones, "correcta": correcta}
        )

    return limpias


def crear_actividad(event, curso_id):
    payload = sesion(event)
    acceso = membresia(payload["sub"], curso_id)
    if acceso["rol"] != "DOCENTE":
        raise ErrorApi(403, "Solo el docente del curso puede crear actividades.")

    datos = leer_cuerpo(event)
    tipo = str(datos.get("tipo") or "quiz").lower()
    if tipo not in ("quiz", "tarea"):
        raise ErrorApi(400, "El tipo debe ser 'quiz' o 'tarea'.")

    titulo = exigir_texto(datos.get("titulo"), "titulo", 3, 120)
    descripcion = exigir_texto(datos.get("descripcion") or "", "descripcion", 0, 1000)

    try:
        puntaje = int(datos.get("puntaje_max") or 5)
    except (TypeError, ValueError):
        raise ErrorApi(400, "El puntaje debe ser un número entero.")
    if not 1 <= puntaje <= 100:
        raise ErrorApi(400, "El puntaje debe estar entre 1 y 100.")

    fecha_limite = datos.get("fecha_limite") or None
    if fecha_limite:
        try:
            a_datetime(str(fecha_limite))
        except ValueError:
            raise ErrorApi(400, "La fecha límite no es válida.")

    preguntas = _validar_preguntas(tipo, datos.get("preguntas"))

    actividad_id = nuevo_id()
    tabla.put_item(
        Item={
            "pk": f"COURSE#{curso_id}",
            "sk": f"ACT#{actividad_id}",
            "id": actividad_id,
            "curso_id": curso_id,
            "titulo": titulo,
            "descripcion": descripcion,
            "tipo": tipo,
            "puntaje_max": puntaje,
            "fecha_limite": fecha_limite,
            "preguntas": preguntas,
            "creado_en": ahora_iso(),
        }
    )

    return responder(
        201,
        {
            "actividad": {
                "id": actividad_id,
                "titulo": titulo,
                "tipo": tipo,
                "puntaje_max": puntaje,
            }
        },
    )


def detalle_actividad(event, curso_id, actividad_id):
    payload = sesion(event)
    acceso = membresia(payload["sub"], curso_id)
    actividad = actividad_por_id(curso_id, actividad_id)
    curso = curso_por_id(curso_id)

    salida = {
        "actividad": dict(actividad),
        "curso": {"id": curso["id"], "nombre": curso["nombre"]},
        "rol": acceso["rol"],
    }

    if acceso["rol"] == "DOCENTE":
        entregas = consultar(f"ACT#{actividad_id}", "SUB#")
        entregas.sort(key=lambda e: e.get("entregado_en") or "")
        salida["entregas"] = entregas
    else:
        entrega = obtener(f"ACT#{actividad_id}", f"SUB#{payload['sub']}")
        salida["entrega"] = entrega

        # El estudiante no debe recibir las respuestas correctas antes de entregar.
        if not entrega or entrega.get("estado") != "CALIFICADA":
            salida["actividad"]["preguntas"] = [
                {clave: valor for clave, valor in pregunta.items() if clave != "correcta"}
                for pregunta in (actividad.get("preguntas") or [])
            ]

    return responder(200, salida)


def entregar(event, curso_id, actividad_id):
    payload = sesion(event)
    acceso = membresia(payload["sub"], curso_id)
    if acceso["rol"] != "ESTUDIANTE":
        raise ErrorApi(403, "Solo los estudiantes entregan actividades.")

    actividad = actividad_por_id(curso_id, actividad_id)

    if actividad.get("fecha_limite"):
        if datetime.now(timezone.utc) > a_datetime(actividad["fecha_limite"]):
            raise ErrorApi(403, "El plazo de entrega ya venció.")

    datos = leer_cuerpo(event)
    respuestas = datos.get("respuestas") or []
    texto = exigir_texto(datos.get("texto") or "", "texto", 0, 5000)

    if actividad.get("tipo") == "tarea" and len(texto) < 5:
        raise ErrorApi(400, "Escribe tu respuesta (mínimo 5 caracteres).")

    preguntas = actividad.get("preguntas") or []
    aciertos = 0
    evaluables = 0

    if actividad.get("tipo") == "quiz":
        if not isinstance(respuestas, list) or not respuestas:
            raise ErrorApi(400, "Responde al menos una pregunta.")

        mapa = {}
        respuestas_limpias = []
        for respuesta in respuestas[: max(len(preguntas), 30)]:
            if not isinstance(respuesta, dict):
                continue
            try:
                idx = int(respuesta.get("indice"))
            except (TypeError, ValueError):
                continue
            valor_str = str(respuesta.get("valor", ""))[:2000]
            mapa[idx] = valor_str
            respuestas_limpias.append({"indice": idx, "valor": valor_str})
        respuestas = respuestas_limpias

        for indice, pregunta in enumerate(preguntas):
            if pregunta.get("tipo") == "abierta" or pregunta.get("correcta") is None:
                continue
            evaluables += 1
            if mapa.get(indice) == str(pregunta.get("correcta")):
                aciertos += 1

    puntaje_max = int(actividad.get("puntaje_max") or 5)
    queda_abierta = any(p.get("tipo") == "abierta" for p in preguntas)

    if actividad.get("tipo") == "quiz" and evaluables and not queda_abierta:
        nota = round(aciertos / evaluables * puntaje_max, 1)
        estado = "CALIFICADA"
        feedback = f"Calificación automática: {aciertos} de {evaluables} correctas."
        calificado_en = ahora_iso()
        nota = Decimal(str(nota))
    else:
        nota = None
        estado = "ENTREGADA"
        feedback = ""
        calificado_en = None

    entrega = {
        "pk": f"ACT#{actividad_id}",
        "sk": f"SUB#{payload['sub']}",
        "actividad_id": actividad_id,
        "curso_id": curso_id,
        "estudiante_id": payload["sub"],
        "estudiante_nombre": payload["nombre"],
        "respuestas": respuestas,
        "texto": texto,
        "estado": estado,
        "nota": nota,
        "feedback": feedback,
        "entregado_en": ahora_iso(),
        "calificado_en": calificado_en,
    }

    try:
        tabla.put_item(Item=entrega, ConditionExpression="attribute_not_exists(pk)")
    except tabla.meta.client.exceptions.ConditionalCheckFailedException:
        raise ErrorApi(409, "Ya entregaste esta actividad.")

    return responder(201, {"entrega": entrega})


def calificar(event, curso_id, actividad_id):
    payload = sesion(event)
    acceso = membresia(payload["sub"], curso_id)
    if acceso["rol"] != "DOCENTE":
        raise ErrorApi(403, "Solo el docente puede calificar.")

    actividad = actividad_por_id(curso_id, actividad_id)
    datos = leer_cuerpo(event)

    estudiante_id = str(datos.get("estudiante_id") or "").strip()
    if not estudiante_id:
        raise ErrorApi(400, "Falta el estudiante.")

    try:
        nota = float(datos.get("nota"))
    except (TypeError, ValueError):
        raise ErrorApi(400, "La nota debe ser un número.")

    maximo = float(actividad.get("puntaje_max") or 5)
    if not 0 <= nota <= maximo:
        raise ErrorApi(400, f"La nota debe estar entre 0 y {maximo:g}.")

    feedback = str(datos.get("feedback") or "").strip()[:1000]

    try:
        tabla.update_item(
            Key={"pk": f"ACT#{actividad_id}", "sk": f"SUB#{estudiante_id}"},
            UpdateExpression="SET estado = :e, nota = :n, feedback = :f, calificado_en = :c",
            ConditionExpression="attribute_exists(pk)",
            ExpressionAttributeValues={
                ":e": "CALIFICADA",
                ":n": Decimal(str(round(nota, 1))),
                ":f": feedback,
                ":c": ahora_iso(),
            },
        )
    except tabla.meta.client.exceptions.ConditionalCheckFailedException:
        raise ErrorApi(404, "No existe una entrega de ese estudiante.")

    return responder(200, {"ok": True})


# ----------------------------------------------------------------------
# ----------------------------------------------------------------------
# Salud y Enrutador
# ----------------------------------------------------------------------
def estado_salud():
    return responder(
        200,
        {
            "ok": True,
            "servicio": "aula-cloud-api",
            "estado": "operativo",
            "region": os.environ.get("AWS_REGION", "us-east-1"),
            "timestamp": ahora_iso(),
        },
    )


RUTAS = [
    ("GET", r"^/$", lambda e, p: estado_salud()),
    ("GET", r"^/health$", lambda e, p: estado_salud()),
    ("POST", r"^/auth/register$", lambda e, p: registrar(e)),
    ("POST", r"^/auth/login$", lambda e, p: iniciar_sesion(e)),
    ("GET", r"^/auth/me$", lambda e, p: mi_perfil(e)),
    ("GET", r"^/cursos$", lambda e, p: listar_cursos(e)),
    ("POST", r"^/cursos$", lambda e, p: crear_curso(e)),
    ("POST", r"^/cursos/unirse$", lambda e, p: unirse_curso(e)),
    ("GET", r"^/cursos/([A-Za-z0-9]+)$", lambda e, p: detalle_curso(e, p[0])),
    ("POST", r"^/cursos/([A-Za-z0-9]+)/actividades$", lambda e, p: crear_actividad(e, p[0])),
    ("GET", r"^/cursos/([A-Za-z0-9]+)/actividades/([A-Za-z0-9]+)$",
     lambda e, p: detalle_actividad(e, p[0], p[1])),
    ("POST", r"^/cursos/([A-Za-z0-9]+)/actividades/([A-Za-z0-9]+)/entregas$",
     lambda e, p: entregar(e, p[0], p[1])),
    ("POST", r"^/cursos/([A-Za-z0-9]+)/actividades/([A-Za-z0-9]+)/calificar$",
     lambda e, p: calificar(e, p[0], p[1])),
]


def _registrar_log(nivel, metodo, ruta, codigo, inicio, context, detalle=None):
    evento_log = {
        "nivel": nivel,
        "metodo": metodo,
        "ruta": ruta,
        "status": codigo,
        "duracion_ms": round((time.perf_counter() - inicio) * 1000, 2),
        "request_id": getattr(context, "aws_request_id", "-"),
    }
    if detalle:
        evento_log["detalle"] = detalle
    print(json.dumps(evento_log, ensure_ascii=False))


def lambda_handler(event, context):
    global _ORIGEN_ACTUAL
    inicio = time.perf_counter()
    _ORIGEN_ACTUAL = _resolver_origen(event)

    metodo = (event.get("requestContext", {}).get("http", {}).get("method") or "GET").upper()
    ruta = event.get("rawPath") or "/"

    if metodo == "OPTIONS":
        return {"statusCode": 204, "headers": _cabeceras_respuesta(), "body": ""}

    try:
        for metodo_ruta, patron, manejador in RUTAS:
            if metodo_ruta != metodo:
                continue
            coincidencia = re.match(patron, ruta)
            if coincidencia:
                respuesta = manejador(event, coincidencia.groups())
                _registrar_log("INFO", metodo, ruta, respuesta.get("statusCode", 200), inicio, context)
                return respuesta

        raise ErrorApi(404, f"Ruta no encontrada: {metodo} {ruta}")

    except ErrorApi as error:
        nivel = "WARN" if error.codigo < 500 else "ERROR"
        _registrar_log(nivel, metodo, ruta, error.codigo, inicio, context, error.mensaje)
        return responder(error.codigo, {"ok": False, "error": error.mensaje})

    except Exception as exc:
        traceback.print_exc()
        _registrar_log("ERROR", metodo, ruta, 500, inicio, context, str(exc))
        return responder(500, {"ok": False, "error": "Ocurrió un error inesperado."})
