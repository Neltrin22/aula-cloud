/**
 * Aula Cloud — aplicación de una sola página (vanilla JS).
 * Router por hash, vistas renderizadas como HTML y eventos delegados.
 */
const app = document.getElementById("app");
const Estado = { usuario: null };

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

function cargando(texto = "Cargando…") {
  return `<div class="loading"><span class="spinner"></span><p>${esc(texto)}</p></div>`;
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
    alerta: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>'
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
            ${icono("panel")}<span>Panel</span>
          </a>
        </nav>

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
          <div class="topbar-actions">${opciones.acciones || ""}</div>
        </header>
        <div class="content">${contenido}</div>
      </main>
    </div>`;
}

function montarLayout() {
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
          <span class="brand-text"><strong>Aula Cloud</strong><small>Plataforma educativa</small></span>
        </div>

        <h1>Enseña, evalúa y aprende en un solo lugar.</h1>
        <p class="auth-lead">
          Cursos, actividades interactivas con calificación automática y un panel de notas
          para docentes y estudiantes.
        </p>

        <ul class="auth-features">
          <li>${icono("check")}Actividades tipo quiz y tareas abiertas</li>
          <li>${icono("check")}Inscripción de estudiantes con código</li>
          <li>${icono("check")}Calificación automática y manual</li>
        </ul>

        <p class="auth-foot">Proyecto Final · Cloud Computing · UDEA 2026</p>
      </section>

      <section class="auth-panel">
        <div class="auth-card">
          ${Api.configurada ? "" : '<p class="form-error" style="margin-bottom:16px">Falta configurar la URL de la API en <code>js/config.js</code>.</p>'}
          <div class="tabs" role="tablist">
            <button type="button" class="tab activo" data-modo="login">Ingresar</button>
            <button type="button" class="tab" data-modo="registro">Crear cuenta</button>
          </div>
          <div id="form-zona"></div>
        </div>
      </section>
    </div>`;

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
        <label class="field">
          <span>Me registro como</span>
          <select name="rol">
            <option value="DOCENTE">Docente</option>
            <option value="ESTUDIANTE">Estudiante</option>
          </select>
        </label>` : ""}

      <label class="field">
        <span>Correo</span>
        <input name="correo" type="email" autocomplete="email" placeholder="tu@correo.com" required>
      </label>

      <label class="field">
        <span>Contraseña</span>
        <input name="password" type="password" autocomplete="${registro ? "new-password" : "current-password"}"
               placeholder="Mínimo 8 caracteres" minlength="8" required>
      </label>

      <p class="form-error" id="auth-error" hidden></p>

      <button class="btn primary block" type="submit">
        ${registro ? "Crear mi cuenta" : "Ingresar"}
      </button>

      ${registro ? "" : `<p class="hint">¿No tienes cuenta? Usa la pestaña <strong>Crear cuenta</strong>.</p>`}
    </form>`;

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
      boton.textContent = registro ? "Crear mi cuenta" : "Ingresar";
    }
  };
}

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */
function tarjetaCurso(curso) {
  const esDocente = curso.rol === "DOCENTE";
  return `
    <a class="course-card" href="#/curso/${encodeURIComponent(curso.id)}">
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
         <p>${esDocente ? "Aún no has creado ningún curso." : "Todavía no estás inscrito en ningún curso."}</p>
       </div>`;

  const accion = esDocente
    ? `<h3>Crear curso</h3>
       <p class="muted">Crea un espacio y comparte el código con tus estudiantes.</p>
       <form id="form-accion" class="form">
         <label class="field"><span>Nombre del curso</span>
           <input name="nombre" placeholder="Bases de Datos" minlength="3" maxlength="80" required>
         </label>
         <button class="btn primary block" type="submit">${icono("mas")}Crear curso</button>
       </form>`
    : `<h3>Unirme a un curso</h3>
       <p class="muted">Pídele el código de 6 caracteres a tu docente.</p>
       <form id="form-accion" class="form">
         <label class="field"><span>Código del curso</span>
           <input name="codigo" placeholder="ABC123" maxlength="6" style="text-transform:uppercase" required>
         </label>
         <button class="btn primary block" type="submit">${icono("mas")}Inscribirme</button>
       </form>`;

  app.innerHTML = layout(
    `<section class="hero">
       <div>
         <h2>Hola, ${esc(nombre)}</h2>
         <p>${esDocente
            ? "Gestiona tus cursos, publica actividades y califica entregas."
            : "Revisa tus actividades pendientes y tus notas."}</p>
       </div>
       <div class="hero-stats">
         <div class="stat"><strong>${cursos.length}</strong><span>${cursos.length === 1 ? "curso" : "cursos"}</span></div>
       </div>
     </section>

     <div class="panel-grid">
       <section class="card">
         <div class="card-head">
           <h3>Mis cursos</h3>
           <span class="muted">${cursos.length}</span>
         </div>
         ${lista}
       </section>

       <aside class="card">
         ${accion}
       </aside>
     </div>`,
    { titulo: "Panel" }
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
      toast(esDocente ? "Curso creado." : "Te inscribiste en el curso.");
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
function filaActividad(cursoId, actividad, esDocente) {
  const estado = !esDocente && actividad.mi_entrega
    ? (actividad.mi_entrega.estado === "CALIFICADA"
        ? `<span class="badge success">${actividad.mi_entrega.nota}/${actividad.puntaje_max}</span>`
        : `<span class="badge warning">Entregada</span>`)
    : "";

  const iconoActividad = actividad.tipo === "quiz" ? "Quiz" : "Tarea";

  return `
    <a class="activity" href="#/curso/${encodeURIComponent(cursoId)}/actividad/${encodeURIComponent(actividad.id)}">
      <span class="activity-icon">${actividad.tipo === "quiz" ? "Q" : "T"}</span>
      <span class="activity-body">
        <strong>${esc(actividad.titulo)}</strong>
        <small>${esc(iconoActividad)} · ${actividad.puntaje_max} pts · ${esc(fmtFecha(actividad.fecha_limite))}</small>
      </span>
      <span class="activity-meta">
        ${estado}
        <span class="chev">›</span>
      </span>
    </a>`;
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
         <p>${esDocente ? "Crea la primera actividad para tus estudiantes." : "El docente aún no ha publicado actividades."}</p>
       </div>`;

  const accion = esDocente
    ? `<a class="btn primary" href="#/curso/${encodeURIComponent(datos.curso.id)}/nueva">${icono("mas")}Nueva actividad</a>`
    : "";

  app.innerHTML = layout(
    `<a class="back" href="#/panel">${icono("volver")}Volver al panel</a>

     <section class="course-head">
       <div>
         <span class="badge ${esDocente ? "primary" : "neutral"}">${esDocente ? "Docente" : "Estudiante"}</span>
         <h2>${esc(datos.curso.nombre)}</h2>
         <p class="muted">Docente: ${esc(datos.curso.docente_nombre || "—")}</p>
       </div>
       <div class="course-code-box">
         <span>Código de invitación</span>
         <button class="code-copy" id="copiar-codigo" title="Copiar código">
           ${esc(datos.curso.codigo)} ${icono("copiar")}
         </button>
       </div>
     </section>

     <section class="card">
       <div class="card-head">
         <h3>Actividades</h3>
         <span class="muted">${actividades.length}</span>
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
        toast("Código copiado.");
      } catch (error) {
        toast("No se pudo copiar. El código es " + datos.curso.codigo, "error");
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
         <p class="hint">Marca el círculo de la opción correcta. Deja vacías las que no uses.</p>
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
             placeholder="Escribe aquí la pregunta" maxlength="400">

      ${opciones}
      ${verdadero}
      ${pregunta.tipo === "abierta" ? '<p class="hint">El estudiante escribe su respuesta y tú la calificas manualmente.</p>' : ""}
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
    `<a class="back" href="#/curso/${encodeURIComponent(cursoId)}">${icono("volver")}Volver al curso</a>

     <form id="form-actividad" class="card form">
       <div class="card-head"><h3>Nueva actividad</h3></div>

       <div class="grid-2">
         <label class="field">
           <span>Título</span>
           <input name="titulo" maxlength="120" placeholder="Quiz de normalización" required>
         </label>
         <label class="field">
           <span>Tipo</span>
           <select name="tipo" id="tipo-actividad">
             <option value="quiz">Quiz interactivo (calificación automática)</option>
             <option value="tarea">Tarea abierta (calificación manual)</option>
           </select>
         </label>
       </div>

       <label class="field">
         <span>Descripción</span>
         <textarea name="descripcion" rows="3" maxlength="1000"
                   placeholder="Instrucciones para los estudiantes"></textarea>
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
           <h4>Preguntas</h4>
           <button type="button" class="btn ghost small" id="agregar-pregunta">${icono("mas")}Agregar</button>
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

  const preguntasHtml = (actividad.preguntas || []).map((pregunta, indice) => {
    if (pregunta.tipo === "abierta") {
      return `
        <div class="question">
          <p class="question-text">${indice + 1}. ${esc(pregunta.enunciado)}</p>
          <textarea name="q${indice}" data-abierta="${indice}" rows="3" placeholder="Tu respuesta"></textarea>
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

  const volver = `<a class="back" href="#/curso/${encodeURIComponent(cursoId)}">${icono("volver")}Volver al curso</a>`;
  const meta = `<div class="meta-row">
      <span class="badge neutral">${actividad.tipo === "quiz" ? "Quiz" : "Tarea"}</span>
      <span class="badge neutral">${actividad.puntaje_max} pts</span>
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
                      <input name="feedback" value="${esc(entrega.feedback || "")}" placeholder="Comentario para el estudiante">
                    </label>
                  </div>
                  <button class="btn primary small" type="submit">Guardar calificación</button>
                </form>
              </div>
            </details>`;
        }).join("")
      : `<div class="empty small"><p>Aún no hay entregas para esta actividad.</p></div>`;

    app.innerHTML = layout(
      `${volver}
       <section class="course-head">
         <div>
           <h2>${esc(actividad.titulo)}</h2>
           <p class="muted">${esc(actividad.descripcion || "Sin descripción")}</p>
           ${meta}
         </div>
         <div class="stat"><strong>${entregas.length}</strong><span>entregas</span></div>
       </section>

       <section class="card">
         <div class="card-head"><h3>Entregas</h3><span class="muted">${entregas.length}</span></div>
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
          ? `<div class="nota-box">
               <span class="nota">${entrega.nota}</span>
               <span class="nota-total">/ ${actividad.puntaje_max}</span>
               <p class="muted">${esc(entrega.feedback || "Sin retroalimentación.")}</p>
             </div>`
          : `<p class="muted">Entregaste el ${esc(fmtFecha(entrega.entregado_en))}. Espera la calificación del docente.</p>`}
        <div class="revision">
          ${actividad.tipo === "tarea"
            ? `<div class="review-item"><p class="review-q">Tu respuesta</p><p class="review-a">${esc(entrega.texto || "")}</p></div>`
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
    `${volver}
     <section class="course-head">
       <div>
         <h2>${esc(actividad.titulo)}</h2>
         <p class="muted">${esc(actividad.descripcion || "Sin descripción")}</p>
         ${meta}
       </div>
     </section>
     ${cuerpo}`,
    { titulo: actividad.titulo }
  );

  montarLayout();

  const formulario = document.getElementById("form-entrega");
  if (!formulario) return;

  formulario.onsubmit = async (evento) => {
    evento.preventDefault();
    const boton = formulario.querySelector("button");
    const datosFormulario = new FormData(formulario);
    const respuestas = [];
    let texto = "";

    if (actividad.tipo === "tarea") {
      texto = String(datosFormulario.get("texto") || "");
    } else {
      (actividad.preguntas || []).forEach((pregunta, indice) => {
        const valor = datosFormulario.get(`q${indice}`);
        if (valor !== null && valor !== "") {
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
      boton.textContent = "Enviar";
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
