/**
 * Aula Cloud — aplicación de una sola página (vanilla JS).
 * Router por hash, modo claro/oscuro, KPIs académicos y eventos delegados.
 */
const app = document.getElementById("app");
const Estado = { usuario: null, salud: null };

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */
const $ = (selector, raiz = document) => raiz.querySelector(selector);
const $$ = (selector, raiz = document) => Array.from(raiz.querySelectorAll(selector));

function esc(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caracter) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[caracter]));
}

function iniciales(nombre) {
  return String(nombre || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

function acentoCurso(semilla) {
  const texto = String(semilla || "");
  let suma = 0;
  for (let i = 0; i < texto.length; i += 1) {
    suma = (suma + texto.charCodeAt(i) * (i + 1)) % 997;
  }
  return suma % 5;
}

function fmtFecha(iso) {
  if (!iso) return "Sin fecha límite";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "Fecha inválida";
  return fecha.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
}

function fmtCorta(iso) {
  if (!iso) return "—";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  return fecha.toLocaleDateString("es-CO", { day: "2-digit", month: "short" });
}

function temaActual() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

function alternarTema() {
  const nuevo = temaActual() === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", nuevo);
  try {
    localStorage.setItem("aula_tema", nuevo);
  } catch (e) {}
  $$("[data-accion='tema']").forEach((boton) => {
    boton.innerHTML = icono(nuevo === "dark" ? "sol" : "luna");
    boton.title = nuevo === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
  });
}

function botonTema() {
  const oscuro = temaActual() === "dark";
  return `<button type="button" class="icon-btn" data-accion="tema" title="${oscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}">
    ${icono(oscuro ? "sol" : "luna")}
  </button>`;
}

function toast(mensaje, tipo = "ok") {
  const contenedor = document.getElementById("toasts");
  const nodo = document.createElement("div");
  nodo.className = "toast " + tipo;
  nodo.textContent = mensaje;
  contenedor.appendChild(nodo);
  setTimeout(() => {
    nodo.classList.add("saliendo");
    setTimeout(() => nodo.remove(), 250);
  }, 3600);
}

function cargando() {
  return `
    <div class="skeleton-wrap" aria-busy="true" aria-label="Cargando contenido">
      <div class="skel h-lg"></div>
      <div class="skel h-md"></div>
    </div>`;
}

function ir(destino) {
  if (location.hash === destino) {
    render();
  } else {
    location.hash = destino;
  }
}

function icono(nombre) {
  const trazos = {
    panel: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    libro: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20"/>',
    salir: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    mas: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    usuario: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
    volver: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
    documento: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    alerta: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>',
    sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    luna: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    ojo: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>'
  };

  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${trazos[nombre] || ""}</svg>`;
}

function insigniaEstado(estado) {
  const mapa = {
    CALIFICADA: ["success", "Calificada"],
    ENTREGADA: ["warning", "Por calificar"],
    PENDIENTE: ["neutral", "Pendiente"]
  };
  const [clase, texto] = mapa[estado] || ["neutral", estado || "Pendiente"];
  return `<span class="badge ${clase}">${texto}</span>`;
}

function pildoraSaludHtml() {
  if (!Estado.salud) {
    return `<div class="api-pill" id="api-status">
      <span class="api-dot"></span><span>Verificando API…</span>
    </div>`;
  }
  if (Estado.salud.ok) {
    return `<div class="api-pill" id="api-status" title="Lambda + API Gateway operativos (${esc(Estado.salud.region || "us-east-1")})">
      <span class="api-dot online"></span><strong>API Online</strong>
      <span class="ms">${Estado.salud.ms} ms</span>
    </div>`;
  }
  return `<div class="api-pill" id="api-status">
    <span class="api-dot offline"></span><span>API sin respuesta</span>
  </div>`;
}

async function verificarSaludApi() {
  const resultado = await Api.salud();
  Estado.salud = resultado;
  const nodo = document.getElementById("api-status");
  if (nodo) {
    nodo.outerHTML = pildoraSaludHtml();
  }
}

/* ------------------------------------------------------------------ */
/* Estructura general                                                  */
/* ------------------------------------------------------------------ */
function layout(contenido, opciones = {}) {
  const usuario = Estado.usuario || {};
  const rol = usuario.rol === "DOCENTE" ? "Docente" : "Estudiante";

  return `
    <div class="shell">
      <aside class="sidebar">
        <a class="brand" href="#/panel">
          <span class="brand-mark">AC</span>
          <span class="brand-text"><strong>Aula Cloud</strong><small>Plataforma educativa</small></span>
        </a>

        <nav class="nav">
          <a class="nav-item activo" href="#/panel">
            ${icono("panel")}<span>Panel principal</span>
          </a>
        </nav>

        ${pildoraSaludHtml()}

        <div class="sidebar-foot">
          <div class="user-card">
            <span class="avatar">${esc(iniciales(usuario.nombre))}</span>
            <span class="user-data">
              <strong>${esc(usuario.nombre)}</strong>
              <small>${rol}</small>
            </span>
          </div>
          <button class="btn ghost block" id="salir">${icono("salir")}Cerrar sesión</button>
        </div>
      </aside>

      <main class="main">
        <header class="topbar">
          <div>
            <p class="eyebrow">${esc(rol)} · Aula Cloud</p>
            <h1>${esc(opciones.titulo || "Panel")}</h1>
          </div>
          <div class="topbar-actions">
            ${opciones.acciones || ""}
            ${botonTema()}
          </div>
        </header>
        <div class="content view-enter">${contenido}</div>
      </main>
    </div>`;
}

function montarEventosTema() {
  $$("[data-accion='tema']").forEach((boton) => {
    boton.onclick = alternarTema;
  });
}

function montarLayout() {
  montarEventosTema();
  const salir = document.getElementById("salir");
  if (salir) {
    salir.onclick = () => {
      Api.cerrar();
      Estado.usuario = null;
      location.hash = "#/login";
      pintarLogin();
    };
  }
}

function pantallaError(mensaje) {
  app.innerHTML = layout(
    `<div class="card empty">
      <div class="empty-icon">${icono("alerta")}</div>
      <h3>Algo no salió bien</h3>
      <p>${esc(mensaje)}</p>
      <button class="btn primary" id="reintentar">Reintentar</button>
    </div>`,
    { titulo: "Error" }
  );
  montarLayout();
  const boton = document.getElementById("reintentar");
  if (boton) boton.onclick = () => render();
}

/* ------------------------------------------------------------------ */
/* Autenticación                                                       */
/* ------------------------------------------------------------------ */
let modoAuth = "login";

function pintarLogin() {
  app.innerHTML = `
    <div class="auth">
      <section class="auth-brand">
        <div class="brand light">
          <span class="brand-mark">AC</span>
          <span class="brand-text"><strong>Aula Cloud</strong><small>Plataforma educativa serverless</small></span>
        </div>

        <h1>Enseña, evalúa y aprende en un solo lugar.</h1>
        <p class="auth-lead">
          Cursos interactivos, calificación automática al instante y retroalimentación académica
          sobre infraestructura 100 % Cloud en AWS.
        </p>

        <ul class="auth-features">
          <li>${icono("check")}Actividades tipo quiz interactivo y tareas abiertas</li>
          <li>${icono("check")}Inscripción inmediata de estudiantes con código</li>
          <li>${icono("check")}Calificación automática, progreso y métricas por grupo</li>
        </ul>

        <div class="auth-arch-pills">
          <span>CloudFront + S3 (OAC)</span>
          <span>API Gateway + Lambda</span>
          <span>DynamoDB Single-Table</span>
          <span>CloudWatch</span>
        </div>

        <p class="auth-foot">Proyecto Final · Cloud Computing · Universidad de Antioquia · 2026</p>
      </section>

      <section class="auth-panel">
        <div class="auth-theme-float">${botonTema()}</div>
        <div class="auth-card view-enter">
          ${Api.configurada ? "" : '<p class="form-error" style="margin-bottom:16px">Falta configurar la URL de la API en <code>js/config.js</code>.</p>'}
          <div class="tabs" role="tablist">
            <button type="button" class="tab ${modoAuth === "login" ? "activo" : ""}" data-modo="login">Ingresar</button>
            <button type="button" class="tab ${modoAuth === "registro" ? "activo" : ""}" data-modo="registro">Crear cuenta</button>
          </div>
          <div id="form-zona"></div>
        </div>
      </section>
    </div>`;

  montarEventosTema();

  $$(".tab").forEach((boton) => {
    boton.onclick = () => {
      modoAuth = boton.dataset.modo;
      $$(".tab").forEach((t) => t.classList.toggle("activo", t === boton));
      pintarFormularioAuth();
    };
  });

  pintarFormularioAuth();
}

function pintarFormularioAuth() {
  const zona = document.getElementById("form-zona");
  const registro = modoAuth === "registro";

  zona.innerHTML = `
    <form id="form-auth" class="form" novalidate>
      ${registro ? `
        <label class="field">
          <span>Nombre completo</span>
          <input name="nombre" type="text" autocomplete="name" placeholder="Ana Pérez" required>
        </label>
        <div class="field">
          <span>Selecciona tu perfil</span>
          <div class="role-grid">
            <label class="role-card">
              <input type="radio" name="rol" value="DOCENTE" checked>
              <strong>Docente</strong>
              <small>Crea cursos, quizzes y califica</small>
            </label>
            <label class="role-card">
              <input type="radio" name="rol" value="ESTUDIANTE">
              <strong>Estudiante</strong>
              <small>Únete con código y entrega</small>
            </label>
          </div>
        </div>` : ""}

      <label class="field">
        <span>Correo electrónico</span>
        <input name="correo" type="email" autocomplete="email" placeholder="tu@udea.edu.co" required>
      </label>

      <label class="field">
        <span>Contraseña</span>
        <div class="pw-wrap">
          <input id="input-pw" name="password" type="password" autocomplete="${registro ? "new-password" : "current-password"}"
                 placeholder="Mínimo 8 caracteres" minlength="8" required>
          <button type="button" class="pw-toggle" id="ver-pw" title="Mostrar u ocultar contraseña">${icono("ojo")}</button>
        </div>
      </label>

      <p class="form-error" id="auth-error" hidden></p>

      <button class="btn primary block" type="submit">
        ${registro ? "Crear mi cuenta" : "Ingresar a Aula Cloud"}
      </button>

      ${registro ? "" : `<p class="hint">¿No tienes cuenta? Usa la pestaña <strong>Crear cuenta</strong>.</p>`}
    </form>`;

  const inputPw = document.getElementById("input-pw");
  const verPw = document.getElementById("ver-pw");
  if (verPw && inputPw) {
    verPw.onclick = () => {
      inputPw.type = inputPw.type === "password" ? "text" : "password";
    };
  }

  const formulario = document.getElementById("form-auth");
  formulario.onsubmit = async (evento) => {
    evento.preventDefault();
    const datos = Object.fromEntries(new FormData(formulario).entries());
    const error = document.getElementById("auth-error");
    const boton = formulario.querySelector("button[type=submit]");

    error.hidden = true;
    boton.disabled = true;
    boton.textContent = "Verificando…";

    try {
      const ruta = registro ? "/auth/register" : "/auth/login";
      const respuesta = await Api.pedir(ruta, { metodo: "POST", cuerpo: datos });

      Api.guardar(respuesta.token, respuesta.usuario);
      Estado.usuario = respuesta.usuario;
      ir("#/panel");
    } catch (excepcion) {
      error.textContent = excepcion.message;
      error.hidden = false;
      boton.disabled = false;
      boton.textContent = registro ? "Crear mi cuenta" : "Ingresar a Aula Cloud";
    }
  };
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */
function tarjetaCurso(curso) {
  const esDocente = curso.rol === "DOCENTE";
  const acento = acentoCurso(curso.codigo || curso.id);
  return `
    <a class="course-card" data-accent="${acento}" href="#/curso/${encodeURIComponent(curso.id)}">
      <div class="course-top">
        <span class="course-icon">${icono("libro")}</span>
        <span class="badge ${esDocente ? "primary" : "neutral"}">${esDocente ? "Docente" : "Estudiante"}</span>
      </div>
      <h4>${esc(curso.nombre)}</h4>
      <p class="course-code">Código <strong>${esc(curso.codigo || "—")}</strong></p>
    </a>`;
}

async function pintarPanel() {
  const { cursos } = await Api.pedir("/cursos");
  const esDocente = Estado.usuario.rol === "DOCENTE";
  const nombre = Estado.usuario.nombre.split(" ")[0];

  const lista = cursos.length
    ? `<div class="course-grid">${cursos.map(tarjetaCurso).join("")}</div>`
    : `<div class="empty small">
         <div class="empty-icon">${icono("libro")}</div>
         <p>${esDocente ? "Aún no has creado ningún curso. Crea el primero a la derecha." : "Todavía no estás inscrito en ningún curso. Ingresa un código para empezar."}</p>
       </div>`;

  const accion = esDocente
    ? `<h3>Crear curso</h3>
       <p class="muted" style="margin-bottom:14px">Crea un espacio académico y comparte el código único con tus estudiantes.</p>
       <form id="form-accion" class="form">
         <label class="field"><span>Nombre del curso</span>
           <input name="nombre" placeholder="Ej. Cloud Computing" minlength="3" maxlength="80" required>
         </label>
         <button class="btn primary block" type="submit">${icono("mas")}Crear curso</button>
       </form>`
    : `<h3>Unirme a un curso</h3>
       <p class="muted" style="margin-bottom:14px">Ingresa el código de 6 caracteres compartido por tu docente.</p>
       <form id="form-accion" class="form">
         <label class="field"><span>Código de invitación</span>
           <input name="codigo" placeholder="ABC123" maxlength="6" style="text-transform:uppercase;letter-spacing:.12em;font-weight:700" required>
         </label>
         <button class="btn primary block" type="submit">${icono("mas")}Inscribirme</button>
       </form>`;

  app.innerHTML = layout(
    `<section class="hero">
       <div>
         <h2>Hola, ${esc(nombre)}</h2>
         <p>${esDocente
            ? "Gestiona tus cursos, diseña evaluaciones interactivas y revisa el desempeño de tus grupos."
            : "Consulta tus cursos inscritos, entregas pendientes y retroalimentación de tus actividades."}</p>
       </div>
       <div class="hero-stats">
         <div class="stat"><strong>${cursos.length}</strong><span>${cursos.length === 1 ? "curso activo" : "cursos activos"}</span></div>
       </div>
     </section>

     <div class="panel-grid">
       <section class="card">
         <div class="card-head">
           <h3>Mis cursos</h3>
           <span class="badge neutral">${cursos.length}</span>
         </div>
         ${lista}
       </section>

       <aside class="card">
         ${accion}
       </aside>
     </div>`,
    { titulo: "Panel principal" }
  );

  montarLayout();

  const formulario = document.getElementById("form-accion");
  formulario.onsubmit = async (evento) => {
    evento.preventDefault();
    const datos = Object.fromEntries(new FormData(formulario).entries());
    const boton = formulario.querySelector("button");
    boton.disabled = true;

    try {
      const ruta = esDocente ? "/cursos" : "/cursos/unirse";
      const respuesta = await Api.pedir(ruta, { metodo: "POST", cuerpo: datos });
      toast(esDocente ? "Curso creado exitosamente." : "Te inscribiste en el curso.");
      ir(`#/curso/${respuesta.curso.id}`);
    } catch (excepcion) {
      toast(excepcion.message, "error");
      boton.disabled = false;
    }
  };
}

/* ------------------------------------------------------------------ */
/* Curso                                                               */
/* ------------------------------------------------------------------ */
function estadoActividadEstudiante(actividad) {
  if (actividad.mi_entrega) {
    if (actividad.mi_entrega.estado === "CALIFICADA") {
      return `<span class="badge success">${actividad.mi_entrega.nota} / ${actividad.puntaje_max}</span>`;
    }
    return `<span class="badge warning">Por calificar</span>`;
  }
  if (actividad.fecha_limite) {
    const restanteMs = new Date(actividad.fecha_limite).getTime() - Date.now();
    if (restanteMs < 0) {
      return `<span class="badge danger">Vencida</span>`;
    }
    if (restanteMs < 24 * 3600 * 1000) {
      return `<span class="badge warning">Vence pronto</span>`;
    }
  }
  return `<span class="badge neutral">Pendiente</span>`;
}

function filaActividad(cursoId, actividad, esDocente) {
  const estado = esDocente
    ? `<span class="badge neutral">${actividad.tipo === "quiz" ? `${actividad.num_preguntas} preg.` : "Abierta"}</span>`
    : estadoActividadEstudiante(actividad);

  const etiquetaTipo = actividad.tipo === "quiz" ? "Quiz interactivo" : "Tarea abierta";

  return `
    <a class="activity" href="#/curso/${encodeURIComponent(cursoId)}/actividad/${encodeURIComponent(actividad.id)}">
      <span class="activity-icon ${actividad.tipo === "tarea" ? "tarea" : ""}">${actividad.tipo === "quiz" ? "Q" : "T"}</span>
      <span class="activity-body">
        <strong>${esc(actividad.titulo)}</strong>
        <small>${esc(etiquetaTipo)} · ${actividad.puntaje_max} pts · ${esc(fmtFecha(actividad.fecha_limite))}</small>
      </span>
      <span class="activity-meta">
        ${estado}
        <span class="chev">›</span>
      </span>
    </a>`;
}

function resumenProgresoEstudiante(actividades) {
  if (!actividades.length) return "";
  const total = actividades.length;
  const entregadas = actividades.filter((a) => Boolean(a.mi_entrega)).length;
  const calificadas = actividades.filter((a) => a.mi_entrega && a.mi_entrega.estado === "CALIFICADA");
  const pct = Math.round((entregadas / total) * 100);

  let promedioTxt = "—";
  if (calificadas.length) {
    const sumaPct = calificadas.reduce((acc, a) => acc + (Number(a.mi_entrega.nota || 0) / Number(a.puntaje_max || 5)) * 100, 0);
    promedioTxt = `${Math.round(sumaPct / calificadas.length)} %`;
  }

  return `
    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Tu avance en el curso</span>
        <span class="kpi-val">${entregadas} / ${total}</span>
        <div class="progress-track"><div class="progress-fill ${pct === 100 ? "success" : ""}" style="width:${pct}%"></div></div>
        <span class="kpi-sub">${pct} % de actividades entregadas</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Pendientes</span>
        <span class="kpi-val">${total - entregadas}</span>
        <span class="kpi-sub">${total - entregadas === 0 ? "Estás al día" : "Actividades por responder"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Rendimiento promedio</span>
        <span class="kpi-val">${promedioTxt}</span>
        <span class="kpi-sub">${calificadas.length} ${calificadas.length === 1 ? "actividad calificada" : "actividades calificadas"}</span>
      </div>
    </div>`;
}

async function pintarCurso(cursoId) {
  const datos = await Api.pedir(`/cursos/${encodeURIComponent(cursoId)}`);
  const esDocente = datos.rol === "DOCENTE";
  const actividades = datos.actividades || [];

  const lista = actividades.length
    ? `<div class="activity-list">${actividades.map((a) => filaActividad(datos.curso.id, a, esDocente)).join("")}</div>`
    : `<div class="empty">
         <div class="empty-icon">${icono("documento")}</div>
         <h3>Sin actividades todavía</h3>
         <p>${esDocente ? "Publica el primer quiz o tarea abierta para tus estudiantes." : "El docente aún no ha publicado actividades en este curso."}</p>
       </div>`;

  const accion = esDocente
    ? `<a class="btn primary" href="#/curso/${encodeURIComponent(datos.curso.id)}/nueva">${icono("mas")}Nueva actividad</a>`
    : "";

  app.innerHTML = layout(
    `<nav class="breadcrumbs" aria-label="Ruta de navegación">
       <a href="#/panel">${icono("volver")}Panel</a>
       <span class="sep">/</span>
       <span class="actual">${esc(datos.curso.nombre)}</span>
     </nav>

     <section class="course-head">
       <div>
         <span class="badge ${esDocente ? "primary" : "neutral"}">${esDocente ? "Docente" : "Estudiante"}</span>
         <h2>${esc(datos.curso.nombre)}</h2>
         <p class="muted">Docente titular: ${esc(datos.curso.docente_nombre || "—")}</p>
       </div>
       <div class="course-code-box">
         <span>Código de invitación</span>
         <button class="code-copy" id="copiar-codigo" title="Clic para copiar código">
           ${esc(datos.curso.codigo)} ${icono("copiar")}
         </button>
       </div>
     </section>

     ${esDocente ? "" : resumenProgresoEstudiante(actividades)}

     <section class="card">
       <div class="card-head">
         <h3>Actividades del curso</h3>
         <span class="badge neutral">${actividades.length}</span>
       </div>
       ${lista}
     </section>`,
    { titulo: datos.curso.nombre, acciones: accion }
  );

  montarLayout();

  const copiar = document.getElementById("copiar-codigo");
  if (copiar) {
    copiar.onclick = async () => {
      try {
        await navigator.clipboard.writeText(datos.curso.codigo);
        toast("Código copiado al portapapeles.");
      } catch (error) {
        toast("El código es " + datos.curso.codigo);
      }
    };
  }
}

/* ------------------------------------------------------------------ */
/* Editor de actividades                                               */
/* ------------------------------------------------------------------ */
let preguntas = [];

function preguntaVacia() {
  return { tipo: "opcion", enunciado: "", opciones: ["", "", "", ""], correcta: 0 };
}

function bloquePregunta(pregunta, indice) {
  const opciones = pregunta.tipo === "opcion"
    ? `<div class="options">
         ${pregunta.opciones.map((opcion, j) => `
           <label class="option-edit">
             <input type="radio" name="correcta-${indice}" data-campo="correcta" data-j="${j}"
                    ${Number(pregunta.correcta) === j ? "checked" : ""}>
             <input type="text" data-campo="opcion" data-j="${j}" value="${esc(opcion)}"
                    placeholder="Opción ${j + 1}">
           </label>`).join("")}
         <p class="hint">Marca el círculo de la opción correcta. Deja vacías las opciones que no uses.</p>
       </div>`
    : "";

  const verdadero = pregunta.tipo === "verdadero"
    ? `<div class="options">
         <label class="option-edit">
           <input type="radio" name="correcta-${indice}" data-campo="correcta" data-j="0"
                  ${Number(pregunta.correcta) === 0 ? "checked" : ""}>
           <span>Verdadero</span>
         </label>
         <label class="option-edit">
           <input type="radio" name="correcta-${indice}" data-campo="correcta" data-j="1"
                  ${Number(pregunta.correcta) === 1 ? "checked" : ""}>
           <span>Falso</span>
         </label>
       </div>`
    : "";

  return `
    <div class="question-card" data-i="${indice}">
      <div class="question-head">
        <span class="q-num">${indice + 1}</span>
        <select data-campo="tipo">
          <option value="opcion" ${pregunta.tipo === "opcion" ? "selected" : ""}>Opción múltiple</option>
          <option value="verdadero" ${pregunta.tipo === "verdadero" ? "selected" : ""}>Verdadero / falso</option>
          <option value="abierta" ${pregunta.tipo === "abierta" ? "selected" : ""}>Respuesta abierta</option>
        </select>
        <button type="button" class="btn ghost small" data-accion="eliminar-pregunta">Eliminar</button>
      </div>

      <input type="text" data-campo="enunciado" value="${esc(pregunta.enunciado)}"
             placeholder="Escribe aquí el enunciado de la pregunta" maxlength="400">

      ${opciones}
      ${verdadero}
      ${pregunta.tipo === "abierta" ? '<p class="hint">El estudiante redactará su respuesta y podrás calificarla manualmente.</p>' : ""}
    </div>`;
}

function renderPreguntas() {
  const zona = document.getElementById("preguntas");
  if (!zona) return;
  zona.innerHTML = preguntas.map(bloquePregunta).join("");
}

function pintarEditor(cursoId) {
  preguntas = [preguntaVacia()];

  app.innerHTML = layout(
    `<nav class="breadcrumbs" aria-label="Ruta de navegación">
       <a href="#/panel">Panel</a>
       <span class="sep">/</span>
       <a href="#/curso/${encodeURIComponent(cursoId)}">Curso</a>
       <span class="sep">/</span>
       <span class="actual">Nueva actividad</span>
     </nav>

     <form id="form-actividad" class="card form">
       <div class="card-head"><h3>Configurar nueva actividad</h3></div>

       <div class="grid-2">
         <label class="field">
           <span>Título</span>
           <input name="titulo" maxlength="120" placeholder="Ej. Quiz de arquitecturas serverless" required>
         </label>
         <label class="field">
           <span>Modalidad</span>
           <select name="tipo" id="tipo-actividad">
             <option value="quiz">Quiz interactivo (calificación automática)</option>
             <option value="tarea">Tarea abierta (calificación manual)</option>
           </select>
         </label>
       </div>

       <label class="field">
         <span>Descripción e instrucciones</span>
         <textarea name="descripcion" rows="3" maxlength="1000"
                   placeholder="Indicaciones o criterios de evaluación para los estudiantes"></textarea>
       </label>

       <div class="grid-2">
         <label class="field">
           <span>Puntaje máximo</span>
           <input name="puntaje_max" type="number" min="1" max="100" step="1" value="5" required>
         </label>
         <label class="field">
           <span>Fecha límite (opcional)</span>
           <input name="fecha_limite" type="datetime-local">
         </label>
       </div>

       <div id="zona-preguntas">
         <div class="section-title">
           <h4>Banco de preguntas</h4>
           <button type="button" class="btn ghost small" id="agregar-pregunta">${icono("mas")}Agregar pregunta</button>
         </div>
         <div id="preguntas"></div>
       </div>

       <div class="form-actions">
         <a class="btn ghost" href="#/curso/${encodeURIComponent(cursoId)}">Cancelar</a>
         <button class="btn primary" type="submit">Publicar actividad</button>
       </div>
     </form>`,
    { titulo: "Nueva actividad" }
  );

  montarLayout();
  renderPreguntas();

  const zonaPreguntas = document.getElementById("preguntas");
  const selectorTipo = document.getElementById("tipo-actividad");
  const zonaQuiz = document.getElementById("zona-preguntas");

  selectorTipo.onchange = () => {
    zonaQuiz.style.display = selectorTipo.value === "quiz" ? "" : "none";
  };

  document.getElementById("agregar-pregunta").onclick = () => {
    preguntas.push(preguntaVacia());
    renderPreguntas();
  };

  zonaPreguntas.addEventListener("input", (evento) => {
    const bloque = evento.target.closest(".question-card");
    if (!bloque) return;
    const indice = Number(bloque.dataset.i);
    const campo = evento.target.dataset.campo;
    if (campo === "enunciado") preguntas[indice].enunciado = evento.target.value;
    if (campo === "opcion") preguntas[indice].opciones[Number(evento.target.dataset.j)] = evento.target.value;
  });

  zonaPreguntas.addEventListener("change", (evento) => {
    const bloque = evento.target.closest(".question-card");
    if (!bloque) return;
    const indice = Number(bloque.dataset.i);
    const campo = evento.target.dataset.campo;

    if (campo === "tipo") {
      const tipo = evento.target.value;
      preguntas[indice].tipo = tipo;
      preguntas[indice].correcta = 0;
      if (tipo === "verdadero") preguntas[indice].opciones = ["Verdadero", "Falso"];
      if (tipo === "opcion") preguntas[indice].opciones = ["", "", "", ""];
      if (tipo === "abierta") preguntas[indice].opciones = [];
      renderPreguntas();
    }

    if (campo === "correcta") {
      preguntas[indice].correcta = Number(evento.target.dataset.j);
    }
  });

  zonaPreguntas.addEventListener("click", (evento) => {
    const boton = evento.target.closest("[data-accion='eliminar-pregunta']");
    if (!boton) return;
    const bloque = boton.closest(".question-card");
    const indice = Number(bloque.dataset.i);
    if (preguntas.length === 1) {
      toast("Debe quedar al menos una pregunta.", "error");
      return;
    }
    preguntas.splice(indice, 1);
    renderPreguntas();
  });

  const formulario = document.getElementById("form-actividad");
  formulario.onsubmit = async (evento) => {
    evento.preventDefault();
    const datos = Object.fromEntries(new FormData(formulario).entries());
    const tipo = datos.tipo;
    const boton = formulario.querySelector("button[type=submit]");

    let payloadPreguntas = [];
    if (tipo === "quiz") {
      for (let i = 0; i < preguntas.length; i += 1) {
        const pregunta = preguntas[i];
        const enunciado = (pregunta.enunciado || "").trim();
        if (enunciado.length < 3) {
          toast(`La pregunta ${i + 1} necesita un enunciado.`, "error");
          return;
        }

        if (pregunta.tipo === "abierta") {
          payloadPreguntas.push({ enunciado, tipo: "abierta", opciones: [], correcta: null });
          continue;
        }

        if (pregunta.tipo === "verdadero") {
          payloadPreguntas.push({ enunciado, tipo: "verdadero", correcta: Number(pregunta.correcta) });
          continue;
        }

        const opciones = pregunta.opciones.map((o) => (o || "").trim());
        const textoCorrecta = opciones[Number(pregunta.correcta)];
        const compactas = opciones.filter(Boolean);

        if (compactas.length < 2 || !textoCorrecta) {
          toast(`La pregunta ${i + 1} necesita al menos 2 opciones y una correcta marcada.`, "error");
          return;
        }

        payloadPreguntas.push({
          enunciado,
          tipo: "opcion",
          opciones: compactas,
          correcta: compactas.indexOf(textoCorrecta)
        });
      }
    }

    const cuerpo = {
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      tipo,
      puntaje_max: Number(datos.puntaje_max),
      fecha_limite: datos.fecha_limite ? new Date(datos.fecha_limite).toISOString() : null,
      preguntas: payloadPreguntas
    };

    boton.disabled = true;
    boton.textContent = "Publicando…";

    try {
      await Api.pedir(`/cursos/${encodeURIComponent(cursoId)}/actividades`, { metodo: "POST", cuerpo });
      toast("Actividad publicada.");
      ir(`#/curso/${encodeURIComponent(cursoId)}`);
    } catch (excepcion) {
      toast(excepcion.message, "error");
      boton.disabled = false;
      boton.textContent = "Publicar actividad";
    }
  };
}

/* ------------------------------------------------------------------ */
/* Actividad: responder y calificar                                    */
/* ------------------------------------------------------------------ */
function mapaRespuestas(respuestas) {
  const mapa = {};
  (respuestas || []).forEach((respuesta) => {
    mapa[Number(respuesta.indice)] = String(respuesta.valor ?? "");
  });
  return mapa;
}

function revision(actividad, respuestas, mostrarCorrectas) {
  const mapa = mapaRespuestas(respuestas);

  return (actividad.preguntas || []).map((pregunta, indice) => {
    const valor = mapa[indice] ?? "";
    let respuesta = valor || "Sin responder";

    if (pregunta.tipo === "opcion" || pregunta.tipo === "verdadero") {
      respuesta = valor === "" ? "Sin responder" : (pregunta.opciones[Number(valor)] ?? valor);
    }

    let correcta = "";
    if (mostrarCorrectas && pregunta.correcta !== null && pregunta.correcta !== undefined) {
      correcta = pregunta.opciones[Number(pregunta.correcta)] ?? "";
    }

    const acierto = mostrarCorrectas && pregunta.correcta !== null && pregunta.correcta !== undefined
      ? (String(pregunta.correcta) === String(valor) ? "bien" : "mal")
      : "";

    return `
      <div class="review-item ${acierto}">
        <p class="review-q">${indice + 1}. ${esc(pregunta.enunciado)}</p>
        <p class="review-a"><span>Respuesta:</span> ${esc(respuesta)}</p>
        ${correcta ? `<p class="review-correcta"><span>Correcta:</span> ${esc(correcta)}</p>` : ""}
      </div>`;
  }).join("");
}

function tarjetaNotaHtml(nota, maximo, feedback) {
  const numNota = Number(nota || 0);
  const numMax = Math.max(1, Number(maximo || 5));
  const pct = Math.max(0, Math.min(100, Math.round((numNota / numMax) * 100)));
  const clase = pct >= 80 ? "alta" : (pct >= 60 ? "media" : "baja");
  const radio = 26;
  const circunferencia = 2 * Math.PI * radio;
  const offset = circunferencia - (pct / 100) * circunferencia;

  return `
    <div class="nota-box ${clase}">
      <div class="grade-ring" aria-hidden="true">
        <svg viewBox="0 0 64 64">
          <circle class="ring-bg" cx="32" cy="32" r="${radio}"></circle>
          <circle class="ring-fg" cx="32" cy="32" r="${radio}"
                  stroke-dasharray="${circunferencia.toFixed(1)}"
                  stroke-dashoffset="${offset.toFixed(1)}"></circle>
        </svg>
        <span>${pct}%</span>
      </div>
      <div class="nota-info">
        <div class="nota-row">
          <span class="nota">${numNota}</span>
          <span class="nota-total">/ ${numMax} pts</span>
        </div>
        <p>${esc(feedback || "Sin retroalimentación adicional.")}</p>
      </div>
    </div>`;
}

function kpisDocenteHtml(entregas, puntajeMax) {
  const total = entregas.length;
  const calificadas = entregas.filter((e) => e.estado === "CALIFICADA");
  const pendientes = total - calificadas.length;

  let promedio = "—";
  if (calificadas.length) {
    const suma = calificadas.reduce((acc, e) => acc + Number(e.nota || 0), 0);
    promedio = `${(suma / calificadas.length).toFixed(1)} / ${puntajeMax}`;
  }

  return `
    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">Entregas recibidas</span>
        <span class="kpi-val">${total}</span>
        <span class="kpi-sub">${total === 1 ? "Estudiante entregó" : "Estudiantes entregaron"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Estado de revisión</span>
        <span class="kpi-val">${calificadas.length} / ${total}</span>
        <span class="kpi-sub">${pendientes === 0 ? "Todo calificado" : `${pendientes} por calificar`}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Promedio del grupo</span>
        <span class="kpi-val">${promedio}</span>
        <span class="kpi-sub">${calificadas.length ? "Sobre entregas calificadas" : "Aún sin notas"}</span>
      </div>
    </div>`;
}

function formularioEntrega(actividad) {
  if (actividad.tipo === "tarea") {
    return `
      <form id="form-entrega" class="form">
        <label class="field">
          <span>Tu respuesta</span>
          <textarea name="texto" rows="8" maxlength="5000" placeholder="Escribe tu desarrollo aquí…" required></textarea>
        </label>
        <button class="btn primary" type="submit">Enviar tarea</button>
      </form>`;
  }

  const totalPreguntas = (actividad.preguntas || []).length;
  const preguntasHtml = (actividad.preguntas || []).map((pregunta, indice) => {
    if (pregunta.tipo === "abierta") {
      return `
        <div class="question">
          <p class="question-text">${indice + 1}. ${esc(pregunta.enunciado)}</p>
          <textarea name="q${indice}" data-abierta="${indice}" rows="3" placeholder="Escribe tu respuesta…"></textarea>
        </div>`;
    }

    return `
      <div class="question">
        <p class="question-text">${indice + 1}. ${esc(pregunta.enunciado)}</p>
        <div class="options">
          ${(pregunta.opciones || []).map((opcion, j) => `
            <label class="option">
              <input type="radio" name="q${indice}" value="${j}">
              <span>${esc(opcion)}</span>
            </label>`).join("")}
        </div>
      </div>`;
  }).join("");

  return `
    <div class="quiz-progress">
      <div class="quiz-progress-top">
        <span>Progreso de respuestas</span>
        <span id="quiz-conteo">0 de ${totalPreguntas} respondidas</span>
      </div>
      <div class="progress-track"><div class="progress-fill" id="quiz-barra" style="width:0%"></div></div>
    </div>
    <form id="form-entrega" class="form">
      ${preguntasHtml}
      <button class="btn primary" type="submit">Enviar respuestas</button>
    </form>`;
}

async function pintarActividad(cursoId, actividadId) {
  const datos = await Api.pedir(
    `/cursos/${encodeURIComponent(cursoId)}/actividades/${encodeURIComponent(actividadId)}`
  );
  const actividad = datos.actividad;
  const esDocente = datos.rol === "DOCENTE";

  const migas = `
    <nav class="breadcrumbs" aria-label="Ruta de navegación">
      <a href="#/panel">Panel</a>
      <span class="sep">/</span>
      <a href="#/curso/${encodeURIComponent(cursoId)}">${esc(datos.curso.nombre)}</a>
      <span class="sep">/</span>
      <span class="actual">${esc(actividad.titulo)}</span>
    </nav>`;

  const meta = `<div class="meta-row">
      <span class="badge primary">${actividad.tipo === "quiz" ? "Quiz interactivo" : "Tarea abierta"}</span>
      <span class="badge neutral">Puntaje máx: ${actividad.puntaje_max} pts</span>
      <span class="badge neutral">${esc(fmtFecha(actividad.fecha_limite))}</span>
    </div>`;

  if (esDocente) {
    const entregas = datos.entregas || [];
    const lista = entregas.length
      ? entregas.map((entrega) => {
          const nota = entrega.nota !== null && entrega.nota !== undefined ? `${entrega.nota}` : "—";
          return `
            <details class="submission">
              <summary>
                <span class="avatar small">${esc(iniciales(entrega.estudiante_nombre))}</span>
                <span class="summary-name">${esc(entrega.estudiante_nombre)}</span>
                ${insigniaEstado(entrega.estado)}
                <span class="summary-nota">${nota} / ${actividad.puntaje_max}</span>
                <span class="summary-fecha">${esc(fmtCorta(entrega.entregado_en))}</span>
                <span class="sub-chev">${icono("chevron")}</span>
              </summary>
              <div class="submission-body">
                ${actividad.tipo === "tarea"
                  ? `<div class="review-item"><p class="review-q">Respuesta del estudiante</p><p class="review-a">${esc(entrega.texto || "Sin texto")}</p></div>`
                  : revision(actividad, entrega.respuestas, true)}
                <form class="form grade-form" data-estudiante="${esc(entrega.estudiante_id)}">
                  <div class="grid-2">
                    <label class="field">
                      <span>Nota (0 – ${actividad.puntaje_max})</span>
                      <input name="nota" type="number" min="0" max="${actividad.puntaje_max}" step="0.1"
                             value="${entrega.nota ?? ""}" required>
                    </label>
                    <label class="field">
                      <span>Retroalimentación</span>
                      <input name="feedback" value="${esc(entrega.feedback || "")}" placeholder="Comentario formativo para el estudiante">
                    </label>
                  </div>
                  <button class="btn primary small" type="submit">Guardar calificación</button>
                </form>
              </div>
            </details>`;
        }).join("")
      : `<div class="empty small"><p>Aún no hay entregas registradas para esta actividad.</p></div>`;

    app.innerHTML = layout(
      `${migas}
       <section class="course-head">
         <div>
           <h2>${esc(actividad.titulo)}</h2>
           <p class="muted">${esc(actividad.descripcion || "Sin descripción adicional.")}</p>
           ${meta}
         </div>
       </section>

       ${kpisDocenteHtml(entregas, actividad.puntaje_max)}

       <section class="card">
         <div class="card-head"><h3>Entregas de estudiantes</h3><span class="badge neutral">${entregas.length}</span></div>
         ${lista}
       </section>`,
      { titulo: actividad.titulo }
    );

    montarLayout();

    $$(".grade-form").forEach((formulario) => {
      formulario.onsubmit = async (evento) => {
        evento.preventDefault();
        const datosFormulario = Object.fromEntries(new FormData(formulario).entries());
        const boton = formulario.querySelector("button");
        boton.disabled = true;

        try {
          await Api.pedir(
            `/cursos/${encodeURIComponent(cursoId)}/actividades/${encodeURIComponent(actividadId)}/calificar`,
            {
              metodo: "POST",
              cuerpo: {
                estudiante_id: formulario.dataset.estudiante,
                nota: Number(datosFormulario.nota),
                feedback: datosFormulario.feedback
              }
            }
          );
          toast("Calificación guardada.");
          pintarActividad(cursoId, actividadId);
        } catch (excepcion) {
          toast(excepcion.message, "error");
          boton.disabled = false;
        }
      };
    });

    return;
  }

  // ------------------------- Vista del estudiante -------------------------
  const entrega = datos.entrega;
  let cuerpo;

  if (entrega) {
    const calificada = entrega.estado === "CALIFICADA";
    cuerpo = `
      <section class="card">
        <div class="card-head">
          <h3>Tu entrega</h3>
          ${insigniaEstado(entrega.estado)}
        </div>
        ${calificada
          ? tarjetaNotaHtml(entrega.nota, actividad.puntaje_max, entrega.feedback)
          : `<p class="muted">Entregaste el ${esc(fmtFecha(entrega.entregado_en))}. Tu docente calificará esta actividad pronto.</p>`}
        <div class="revision">
          ${actividad.tipo === "tarea"
            ? `<div class="review-item"><p class="review-q">Tu respuesta enviada</p><p class="review-a">${esc(entrega.texto || "")}</p></div>`
            : revision(actividad, entrega.respuestas, calificada)}
        </div>
      </section>`;
  } else if (actividad.fecha_limite && new Date(actividad.fecha_limite) < new Date()) {
    cuerpo = `<section class="card empty">
        <div class="empty-icon">${icono("reloj")}</div>
        <h3>Plazo vencido</h3>
        <p>La fecha límite era ${esc(fmtFecha(actividad.fecha_limite))}.</p>
      </section>`;
  } else {
    cuerpo = `<section class="card">
        <div class="card-head"><h3>${actividad.tipo === "quiz" ? "Responde el quiz" : "Entrega tu tarea"}</h3></div>
        ${formularioEntrega(actividad)}
      </section>`;
  }

  app.innerHTML = layout(
    `${migas}
     <section class="course-head">
       <div>
         <h2>${esc(actividad.titulo)}</h2>
         <p class="muted">${esc(actividad.descripcion || "Sin descripción adicional.")}</p>
         ${meta}
       </div>
     </section>
     ${cuerpo}`,
    { titulo: actividad.titulo }
  );

  montarLayout();

  const formulario = document.getElementById("form-entrega");
  if (!formulario) return;

  if (actividad.tipo === "quiz") {
    const totalP = (actividad.preguntas || []).length || 1;
    const actualizarProgresoQuiz = () => {
      const fd = new FormData(formulario);
      let contestadas = 0;
      (actividad.preguntas || []).forEach((_, idx) => {
        const v = fd.get(`q${idx}`);
        if (v !== null && String(v).trim() !== "") contestadas += 1;
      });
      const pct = Math.round((contestadas / totalP) * 100);
      const conteoEl = document.getElementById("quiz-conteo");
      const barraEl = document.getElementById("quiz-barra");
      if (conteoEl) conteoEl.textContent = `${contestadas} de ${totalP} respondidas`;
      if (barraEl) {
        barraEl.style.width = `${pct}%`;
        barraEl.classList.toggle("success", contestadas === totalP);
      }
    };
    formulario.addEventListener("change", actualizarProgresoQuiz);
    formulario.addEventListener("input", actualizarProgresoQuiz);
  }

  formulario.onsubmit = async (evento) => {
    evento.preventDefault();
    const boton = formulario.querySelector("button[type=submit]");
    const datosFormulario = new FormData(formulario);
    const respuestas = [];
    let texto = "";

    if (actividad.tipo === "tarea") {
      texto = String(datosFormulario.get("texto") || "");
    } else {
      (actividad.preguntas || []).forEach((_, indice) => {
        const valor = datosFormulario.get(`q${indice}`);
        if (valor !== null && String(valor).trim() !== "") {
          respuestas.push({ indice, valor: String(valor) });
        }
      });
    }

    boton.disabled = true;
    boton.textContent = "Enviando…";

    try {
      await Api.pedir(
        `/cursos/${encodeURIComponent(cursoId)}/actividades/${encodeURIComponent(actividadId)}/entregas`,
        { metodo: "POST", cuerpo: { respuestas, texto } }
      );
      toast("Entrega registrada.");
      pintarActividad(cursoId, actividadId);
    } catch (excepcion) {
      toast(excepcion.message, "error");
      boton.disabled = false;
      boton.textContent = actividad.tipo === "quiz" ? "Enviar respuestas" : "Enviar tarea";
    }
  };
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */
async function render() {
  const partes = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);

  if (!Api.haySesion()) {
    Estado.usuario = null;
  }

  if (!Estado.usuario) {
    pintarLogin();
    return;
  }

  app.innerHTML = cargando();

  try {
    if (partes[0] === "curso" && partes[2] === "nueva") {
      pintarEditor(partes[1]);
    } else if (partes[0] === "curso" && partes[2] === "actividad") {
      await pintarActividad(partes[1], partes[3]);
    } else if (partes[0] === "curso") {
      await pintarCurso(partes[1]);
    } else {
      await pintarPanel();
    }
  } catch (excepcion) {
    pantallaError(excepcion.message);
  }
}

async function iniciar() {
  verificarSaludApi();

  if (Api.haySesion()) {
    try {
      const { usuario } = await Api.pedir("/auth/me");
      Estado.usuario = usuario;
      Api.guardar(Api.token(), usuario);
    } catch (excepcion) {
      Api.cerrar();
      Estado.usuario = null;
    }
  }

  if (!location.hash) {
    location.hash = Estado.usuario ? "#/panel" : "#/login";
  }

  window.addEventListener("hashchange", render);
  await render();
}

iniciar();
