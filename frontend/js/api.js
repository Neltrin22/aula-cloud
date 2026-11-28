/**
 * Cliente HTTP de Aula Cloud.
 * Guarda el token en localStorage y lo envía en cada petición.
 */
window.Api = (function () {
  const BASE = ((window.APP_CONFIG && window.APP_CONFIG.API_URL) || "").replace(/\/+$/, "");
  const CLAVE_TOKEN = "aula_token";
  const CLAVE_USUARIO = "aula_usuario";

  function token() {
    return localStorage.getItem(CLAVE_TOKEN) || "";
  }

  function haySesion() {
    return Boolean(token());
  }

  function guardar(tokenNuevo, usuario) {
    localStorage.setItem(CLAVE_TOKEN, tokenNuevo);
    localStorage.setItem(CLAVE_USUARIO, JSON.stringify(usuario));
  }

  function usuario() {
    try {
      return JSON.parse(localStorage.getItem(CLAVE_USUARIO) || "null");
    } catch (error) {
      return null;
    }
  }

  function cerrar() {
    localStorage.removeItem(CLAVE_TOKEN);
    localStorage.removeItem(CLAVE_USUARIO);
  }

  async function pedir(ruta, opciones = {}) {
    const metodo = opciones.metodo || "GET";
    const cabeceras = { "Content-Type": "application/json" };

    if (token()) {
      cabeceras.Authorization = "Bearer " + token();
    }

    let respuesta;
    try {
      respuesta = await fetch(BASE + ruta, {
        method: metodo,
        headers: cabeceras,
        body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined
      });
    } catch (error) {
      throw new Error("No se pudo conectar con la API. Revisa tu conexión y la URL configurada.");
    }

    let datos = {};
    try {
      datos = await respuesta.json();
    } catch (error) {
      datos = {};
    }

    if (respuesta.status === 401) {
      cerrar();
      if (!location.hash.includes("login")) {
        location.hash = "#/login";
      }
    }

    if (!respuesta.ok || datos.ok === false) {
      throw new Error(datos.error || "La API respondió con un error " + respuesta.status + ".");
    }

    return datos;
  }

  async function salud() {
    if (!BASE) return { ok: false };
    const inicio = performance.now();
    try {
      const respuesta = await fetch(BASE + "/health", { method: "GET" });
      const ms = Math.max(1, Math.round(performance.now() - inicio));
      if (!respuesta.ok) return { ok: false, ms };
      const datos = await respuesta.json().catch(() => ({}));
      return { ok: true, ms, region: datos.region || "us-east-1" };
    } catch (error) {
      return { ok: false };
    }
  }

  return {
    pedir,
    salud,
    guardar,
    usuario,
    cerrar,
    haySesion,
    token,
    configurada: BASE.startsWith("http") && !BASE.includes("REEMPLAZAR"),
    base: BASE
  };
})();
