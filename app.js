/* ============================================================
   BUCOR · Evaluación de Natación — lógica de la app
   ============================================================ */
const CFG = window.BUCOR_CONFIG;
const VALORES = window.BUCOR_VALORES;
const RUBRICA = window.BUCOR_RUBRICA;
const TOTAL_ITEMS = window.BUCOR_TOTAL_ITEMS;
const METAS = window.BUCOR_METAS;
const ACTIVIDADES = window.BUCOR_ACTIVIDADES || [];
const ASISTENCIA = window.BUCOR_ASISTENCIA || [1, 2, 3];
const DIAS = window.BUCOR_DIAS || [];
const HORARIOS = window.BUCOR_HORARIOS || [];
const PREEQUIPO = window.BUCOR_PREEQUIPO || { candidato: { umbral: 100, rubrica: [] }, preequipo: { umbral: 100, rubrica: [] } };
const PRE_SEDES = window.BUCOR_PRE_SEDES || [];
const PRE_DIAS = window.BUCOR_PRE_DIAS || [];
const PRE_HORARIOS = window.BUCOR_PRE_HORARIOS || [];

const supa = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

// Segmento del alumno según su actividad: "nino" (clases para niños) o "adulto" (jóvenes y adultos)
function segmentoAlumno(actividad) {
  if (typeof actividad !== "string" || !actividad.trim()) return null;
  return /niñ/i.test(actividad) ? "nino" : "adulto";
}

/* ---------- estado global ---------- */
const state = {
  user: null,        // auth user
  profile: null,     // { id, nombre, rol, sede_id }
  sedes: [],         // [{id, nombre}]
  trimestres: [],    // [{id, nombre, fecha_inicio, fecha_fin, ...}]
  tsedes: [],        // [{trimestre_id, sede_id}] — sedes involucradas por trimestre
  trimestreActivo: null,
  trimestreSel: null,  // trimestre seleccionado en vistas de admin
  notifs: [],        // notificaciones del usuario
  route: null,       // ruta actual
  alumnoId: null,    // ficha abierta
  preId: null,       // ficha de pre-equipo abierta
  preFiltro: null,   // estado seleccionado en la sección pre-equipo
};

/* ---------- helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sedeNombre = (id) => (state.sedes.find((s) => s.id === id)?.nombre) || "—";
const esSedePrueba = (id) => !!(state.sedePrueba && id === state.sedePrueba.id);
const sedesOficiales = () => state.sedes.filter((s) => !s.es_prueba);
const iniciales = (n) => (n || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const fmtFecha = (f) => { if (!f) return "—"; const [y, m, d] = f.split("-"); return `${d}/${m}/${y}`; };
const hoyISO = () => new Date().toISOString().slice(0, 10);
// ISO local (YYYY-MM-DD) sin corrimiento por zona horaria
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const labelAsistencia = (n) => (n == 1 ? "1 vez" : `${n} veces`);
// arma las <option> de un desplegable a partir de una lista simple
const opciones = (lista, sel) => lista.map((x) =>
  `<option value="${esc(x)}" ${String(x) === String(sel ?? "") ? "selected" : ""}>${esc(x)}</option>`).join("");

// Sedes involucradas en un trimestre (si no hay ninguna definida, se asume que son todas)
function sedesDeTrimestre(trimId) {
  const ids = state.tsedes.filter((x) => x.trimestre_id === trimId).map((x) => x.sede_id);
  return ids.length ? ids : state.sedes.map((s) => s.id);
}
// Metas del trimestre (con derivación por sede). Si no hay trimestre, usa los valores por defecto.
function metasTrimestre(t, nSedes) {
  if (!t) return {
    grupoAlumnos: METAS.alumnosGrupo, grupoAprob: METAS.aprobadosGrupo,
    sedeAlumnos: METAS.alumnosPorCoordinador, sedeAprob: METAS.aprobadosPorCoordinador,
  };
  const n = Math.max(1, nSedes || 1);
  return {
    grupoAlumnos: t.meta_alumnos, grupoAprob: t.meta_aprobados,
    sedeAlumnos: Math.round(t.meta_alumnos / n), sedeAprob: Math.round(t.meta_aprobados / n),
  };
}
const rangoTrim = (t) => t ? `${fmtFecha(t.fecha_inicio)} → ${fmtFecha(t.fecha_fin)}` : "";

let toastT;
function toast(msg, tipo = "") {
  const t = $("#toast");
  t.textContent = msg; t.className = "show " + tipo;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ""), 3200);
}

/* ---------- cálculo de una observación ---------- */
function resumenMarcas(marks) {
  let nl = 0, pl = 0, l = 0, suma = 0, cargados = 0;
  for (const g of RUBRICA) for (const it of g.items) {
    const v = marks[it.key];
    if (v === undefined) continue;
    cargados++; suma += v;
    if (v === 0) nl++; else if (v === 0.5) pl++; else l++;
  }
  const pct = Math.round((suma / TOTAL_ITEMS) * 1000) / 10; // 1 decimal
  return { nl, pl, l, suma, cargados, pct, completo: cargados === TOTAL_ITEMS };
}

/* objetivo y estado a partir de las observaciones ordenadas (asc por fecha) */
function estadoDeObservaciones(obs) {
  if (!obs.length) return { pctBase: null, objetivo: null, aprobado: false, mejorPost: null };
  const pctBase = Number(obs[0].porcentaje);
  const objetivo = Math.min(100, pctBase + METAS.saltoObjetivo);
  const posteriores = obs.slice(1).map((o) => Number(o.porcentaje));
  const mejorPost = posteriores.length ? Math.max(...posteriores) : null;
  const aprobado = mejorPost !== null && mejorPost >= objetivo;
  return { pctBase, objetivo, aprobado, mejorPost };
}

function badgeEstado(row) {
  if (!row.n_obs) return `<span class="badge sin">Sin evaluar</span>`;
  if (row.aprobado) return `<span class="badge ok">✓ Aprobado</span>`;
  // Alcanzó el objetivo pero le falta (o le rechazaron) el video de cierre: todavía no cuenta
  if (row.alcanzo) return `<span class="badge falta-video">⏳ Objetivo logrado · falta video</span>`;
  return `<span class="badge proc">En proceso</span>${row.pendiente_video ? ` <span class="badge falta-video">⏳ Falta video inicial</span>` : ""}`;
}

// ¿El trimestre del alumno exige video para cerrar observaciones? (desde marzo 2027)
const exigeVideo = (trimId) => !!state.trimestres.find((t) => t.id === Number(trimId))?.exige_video;
// Un video "cuenta" si está subido y no fue rechazado
const videoOk = (fila) => fila?.estado === "pendiente" || fila?.estado === "verificado";

/* ---------- verificación por video ---------- */
const MAX_VIDEO = 50 * 1024 * 1024; // 50 MB

function badgeVerif(estado) {
  if (estado === "verificado") return `<span class="badge ok">📹 Verificado</span>`;
  if (estado === "pendiente")  return `<span class="badge proc">📹 A verificar</span>`;
  if (estado === "rechazado")  return `<span class="badge" style="background:var(--rojo-bg);color:var(--rojo)">📹 Rechazado</span>`;
  return `<span class="badge sin">📹 Falta video</span>`; // aprobado sin verificación cargada
}

async function urlFirmada(path) {
  if (!path) return null;
  const { data } = await supa.storage.from("verificaciones").createSignedUrl(path, 3600);
  return data?.signedUrl || null;
}

/* ============================================================
   AUTENTICACIÓN
   ============================================================ */
$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#login-btn"), msg = $("#login-msg");
  btn.disabled = true; btn.textContent = "Ingresando…"; msg.textContent = "";
  const { error } = await supa.auth.signInWithPassword({
    email: $("#login-email").value.trim(),
    password: $("#login-pass").value,
  });
  btn.disabled = false; btn.textContent = "Ingresar";
  if (error) { msg.textContent = "Email o contraseña incorrectos."; }
});

$("#btn-google").addEventListener("click", async () => {
  // Normalizamos la URL de retorno (sin index.html) para que coincida con la lista de Supabase
  const base = (window.location.origin + window.location.pathname).replace(/index\.html?$/i, "");
  const { error } = await supa.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: base },
  });
  if (error) { $("#login-msg").textContent = "No se pudo iniciar con Google: " + error.message; }
});

$("#btn-acct").addEventListener("click", modalCuenta);
$("#btn-notif").addEventListener("click", modalNotificaciones);

function modalCuenta() {
  const rol = state.profile.rol === "admin" ? "Administrador"
    : state.profile.rol === "preequipo" ? "Coordinador de pre-equipo"
    : "Coordinador · " + sedeNombre(state.profile.sede_id);
  abrirModal(`
    <div style="text-align:center">
      <div class="ava" style="width:60px;height:60px;font-size:1.3rem;margin:0 auto 10px">${esc(iniciales(state.profile.nombre || state.user.email))}</div>
      <h3 style="margin:0">${esc(state.profile.nombre || state.user.email)}</h3>
      <p class="muted small" style="margin:4px 0 0">${esc(rol)}</p>
      <p class="muted small" style="margin:2px 0 0">${esc(state.user.email)}</p>
    </div>
    <button class="btn ghost block" id="acct-push" style="margin-top:16px">🔔 Activar avisos en este celular</button>
    <div class="modal-actions" style="justify-content:center;margin-top:14px">
      <button class="btn ghost" id="acct-cerrar">Cerrar</button>
      <button class="btn danger" id="acct-salir">Cerrar sesión</button>
    </div>`);
  $("#acct-push").addEventListener("click", () => activarPush(true));
  $("#acct-cerrar").addEventListener("click", cerrarModal);
  $("#acct-salir").addEventListener("click", async () => { cerrarModal(); await supa.auth.signOut(); });
}

supa.auth.onAuthStateChange((_evt, session) => { arrancar(session); });
supa.auth.getSession().then(({ data }) => arrancar(data.session));

let arrancando = false;
async function arrancar(session) {
  if (!session) { mostrarLogin(); return; }
  if (arrancando) return;
  arrancando = true;
  state.user = session.user;
  try {
    await cargarContexto();
    mostrarApp();
  } catch (err) {
    console.error(err);
    toast("Error cargando datos: " + (err.message || err), "err");
  } finally { arrancando = false; }
}

async function cargarContexto() {
  const [{ data: prof, error: e1 }, { data: sedes, error: e2 },
         { data: trims, error: e3 }, { data: tsedes, error: e4 }] = await Promise.all([
    supa.from("profiles").select("*").eq("id", state.user.id).single(),
    supa.from("sedes").select("*").order("id"),
    supa.from("trimestres").select("*").order("fecha_inicio", { ascending: false }),
    supa.from("trimestre_sedes").select("*"),
  ]);
  if (e1) throw e1; if (e2) throw e2;
  // e3/e4 pueden fallar si todavía no se corrió la migración 03 — lo toleramos
  state.profile = prof;
  state.sedes = sedes || [];
  state.sedePrueba = state.sedes.find((s) => s.es_prueba) || null;   // sede de testeo (fuera de estadísticas)
  state.trimestres = trims || [];
  state.tsedes = tsedes || [];
  state.trimestreActivo = state.trimestres.find((t) => t.activo) || null;
  state.trimestreSel = state.trimestreActivo;
}

function mostrarLogin() {
  $("#screen-app").classList.add("hidden");
  $("#screen-login").classList.remove("hidden");
  $("#form-login").reset();
  clearInterval(notifTimer);
  bienvenidaMostrada = false; // así la próxima vez que entren se vuelve a mostrar el saludo
  window.Gota?.detener();
}

function mostrarApp() {
  $("#screen-login").classList.add("hidden");
  $("#screen-app").classList.remove("hidden");
  $("#acct-ini").textContent = iniciales(state.profile.nombre || state.user.email);
  construirTabs();
  const inicio = state.profile.rol === "admin" ? "tablero"
    : state.profile.rol === "preequipo" ? "pre-candidatos" : "alumnos";
  // Si se entró tocando un push, vamos directo a lo que avisa (ej. el chat del alumno)
  const desdePush = notifPendiente; notifPendiente = null;
  // Si Android cerró la página mientras se cargaba una observación (ej: al ir a la cámara o la galería),
  // volvemos directo a esa observación con lo que ya estaba cargado
  const borrador = !desdePush ? leerBorradorObs(2 * 3600 * 1000) : null;
  if (desdePush) abrirNotificacion(desdePush, inicio);
  else if (borrador) {
    navegar("nueva-obs", { alumnoId: borrador.alumnoId, obsId: borrador.editId || undefined });
    toast("Recuperamos la observación que estabas cargando", "ok");
  }
  else navegar(inicio);
  // Notificaciones: genera recordatorios pendientes, carga inicial + refresco cada 60s
  revisarRecordatorios();
  clearInterval(notifTimer);
  notifTimer = setInterval(cargarNotificaciones, 60000);
  // Saludo de bienvenida (solo una vez por ingreso; no tapa lo que abrió el push ni la observación recuperada)
  if (!desdePush && !borrador) mostrarBienvenida();
  // Gota, el asistente: saluda cuando termina la bienvenida (~6 s)
  window.Gota?.iniciar({ saludar: !desdePush && !borrador, demora: 6800 });
  // Notificaciones push al panel del celular (pide permiso la 1ª vez)
  activarPush();
}

/* ============================================================
   PANTALLA DE BIENVENIDA (saludo + frase motivadora al azar)
   ============================================================ */
const FRASES_BIENVENIDA = [
  "Cada evaluación que hacés transforma el esfuerzo de un alumno en un logro concreto. Gracias por tu compromiso.",
  "Los grandes resultados son la suma de pequeños esfuerzos repetidos día a día. Hoy es uno de esos días.",
  "Detrás de cada progreso hay alguien que confió, enseñó y acompañó. Ese alguien sos vos.",
  "Tu dedicación es lo que convierte las metas en realidades. ¡Que sea un gran día!",
  "Enseñar a nadar también es enseñar a superarse. Gracias por hacerlo posible en cada clase.",
];

let bienvenidaMostrada = false;
function mostrarBienvenida() {
  if (bienvenidaMostrada) return;
  bienvenidaMostrada = true;
  let nombre = (state.profile.nombre || state.user.email || "").trim().split(/\s+/)[0] || "";
  if (nombre) nombre = nombre.charAt(0).toUpperCase() + nombre.slice(1);
  const frase = FRASES_BIENVENIDA[Math.floor(Math.random() * FRASES_BIENVENIDA.length)];
  $("#welcome-hola").textContent = nombre ? `¡Hola, ${nombre}!` : "¡Hola!";
  $("#welcome-frase").textContent = frase;
  const w = $("#welcome");
  w.classList.remove("hidden");
  requestAnimationFrame(() => w.classList.add("visible"));
  setTimeout(() => {
    w.classList.remove("visible");        // inicia el desenfoque de salida (1,1s)
    setTimeout(() => w.classList.add("hidden"), 1200);
  }, 5000);                                // permanece 5 segundos antes de desaparecer
}

/* ============================================================
   NOTIFICACIONES (campanita)
   ============================================================ */
let notifTimer = null;

// Pide a la base que genere los recordatorios de "15 días sin observar" y luego refresca la campanita.
// Es idempotente: si el aviso de ese alumno ya existe, no lo repite.
async function revisarRecordatorios() {
  try { await supa.rpc("generar_recordatorios_observacion"); } catch (e) { /* si aún no se corrió la migración 09, seguimos igual */ }
  await cargarNotificaciones();
}

async function cargarNotificaciones() {
  if (!state.profile) return;
  const { data } = await supa.from("notificaciones").select("*")
    .eq("destinatario_id", state.profile.id).order("creada", { ascending: false }).limit(50);
  state.notifs = data || [];
  pintarCampana();
}

function pintarCampana() {
  const el = $("#notif-count");
  if (!el) return;
  const n = state.notifs.filter((x) => !x.leida).length;
  if (n > 0) { el.textContent = n > 99 ? "99+" : n; el.classList.remove("hidden"); }
  else el.classList.add("hidden");
}

function fmtCuando(ts) {
  if (!ts) return "";
  const d = new Date(ts), p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function modalNotificaciones() {
  const items = state.notifs;
  const lista = items.length ? items.map((x) => `
    <div class="notif-item ${x.leida ? "" : "no-leida"}" data-id="${x.id}" ${x.alumno_id ? `data-alumno="${x.alumno_id}"` : ""} ${x.pre_alumno_id ? `data-pre="${x.pre_alumno_id}"` : ""}>
      <div class="notif-msg">${esc(x.mensaje)}</div>
      <div class="small muted">${fmtCuando(x.creada)}</div>
    </div>`).join("") : `<p class="muted">No tenés notificaciones.</p>`;
  abrirModal(`
    <div style="display:flex;align-items:center;gap:10px">
      <h3 style="margin:0;flex:1">Notificaciones</h3>
      ${items.some((x) => !x.leida) ? `<button class="btn ghost sm" id="notif-todas">Marcar leídas</button>` : ""}
    </div>
    <div id="notif-lista" style="margin-top:10px">${lista}</div>
    <div class="modal-actions"><button class="btn primary" id="notif-cerrar">Cerrar</button></div>`);
  $("#notif-cerrar").addEventListener("click", cerrarModal);
  $("#notif-todas")?.addEventListener("click", async () => { await marcarLeidas(); cerrarModal(); });
  $("#notif-lista").querySelectorAll(".notif-item").forEach((el) => el.addEventListener("click", () => {
    cerrarModal();
    abrirNotificacion(Number(el.dataset.id));
  }));
}

// Abre el destino de una notificación (desde la campanita o tocando el push del celular):
// la marca leída y lleva a la ficha del alumno; si es un mensaje, directo al chat.
// "siNoHay" = solapa a mostrar si la notificación no lleva a ningún lado.
async function abrirNotificacion(nid, siNoHay = null) {
  let n = state.notifs.find((x) => x.id === nid);
  if (!n) {
    const { data } = await supa.from("notificaciones").select("*").eq("id", nid).maybeSingle();
    n = data || null;
  }
  if (n) await marcarUnaLeida(nid);
  // Mensajes (y avisos viejos de comentario/rechazo) llevan directo al chat
  const alChat = ["mensaje", "video_comentario", "video_inicial_comentario",
    "video_rechazado", "video_inicial_rechazado"].includes(n?.tipo);
  const scrollTo = alChat ? "chat-box" : null;
  if (n?.alumno_id) navegar("alumno", { alumnoId: Number(n.alumno_id), scrollTo });
  else if (n?.pre_alumno_id) navegar("pre-alumno", { preId: Number(n.pre_alumno_id), scrollTo });
  else if (siNoHay) navegar(siNoHay);
}

// Si la app se abrió tocando un push, el link trae ?notif=<id>. Lo guardamos y lo limpiamos de la barra.
let notifPendiente = Number(new URLSearchParams(location.search).get("notif")) || null;
if (notifPendiente) history.replaceState(null, "", location.pathname);

// Si la app ya estaba abierta, el service worker nos avisa qué push se tocó
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.tipo === "abrir-notif" && state.profile) abrirNotificacion(Number(e.data.id));
  });
}

async function marcarLeidas() {
  const ids = state.notifs.filter((x) => !x.leida).map((x) => x.id);
  if (!ids.length) return;
  await supa.from("notificaciones").update({ leida: true }).in("id", ids);
  state.notifs.forEach((x) => (x.leida = true));
  pintarCampana();
}

async function marcarUnaLeida(id) {
  const n = state.notifs.find((x) => x.id === id);
  if (n && !n.leida) {
    await supa.from("notificaciones").update({ leida: true }).eq("id", id);
    n.leida = true; pintarCampana();
  }
}

/* ============================================================
   NOTIFICACIONES PUSH (avisos en el panel del celular)
   ============================================================ */
function urlB64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}
function bufToB64Url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Pide permiso (si hace falta), suscribe el dispositivo y guarda la suscripción en la base.
async function activarPush(interactivo = false) {
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      if (interactivo) toast("Este dispositivo no soporta notificaciones push", "err");
      return;
    }
    let perm = Notification.permission;
    if (perm === "default") perm = await Notification.requestPermission();
    if (perm !== "granted") {
      if (interactivo) toast("No se activaron: falta dar permiso de notificaciones", "err");
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlB64ToUint8Array(CFG.VAPID_PUBLIC_KEY),
      });
    }
    await supa.from("push_subscriptions").upsert({
      endpoint: sub.endpoint,
      p256dh: bufToB64Url(sub.getKey("p256dh")),
      auth: bufToB64Url(sub.getKey("auth")),
      usuario_id: state.profile.id,
    }, { onConflict: "endpoint" });
    if (interactivo) toast("Notificaciones activadas en este dispositivo ✅", "ok");
  } catch (e) {
    if (interactivo) toast("No se pudieron activar: " + (e.message || e), "err");
  }
}

/* ============================================================
   NAVEGACIÓN / TABS
   ============================================================ */
function tabsParaRol() {
  if (state.profile.rol === "admin")
    return [["tablero", "📊 Tablero"], ["alumnos", "🏊 Alumnos"], ["verificaciones", "📹 Verif."], ["pre-supervision", "🥇 Pre-equipo"], ["config", "⚙️ Admin."]];
  if (state.profile.rol === "preequipo")
    return [["pre-candidatos", "👀 Candidatos"], ["pre-seguimiento", "🥇 Pre-equipo"]];
  return [["alumnos", "🏊 Mis alumnos"]];
}
function construirTabs() {
  const nav = $("#tabs");
  nav.innerHTML = tabsParaRol().map(([r, t]) =>
    `<button data-route="${r}">${t}</button>`).join("");
  nav.querySelectorAll("button").forEach((b) =>
    b.addEventListener("click", () => navegar(b.dataset.route)));
}
function navegar(route, extra = {}) {
  state.route = route;
  if (extra.alumnoId !== undefined) state.alumnoId = extra.alumnoId;
  if (extra.preId !== undefined) state.preId = extra.preId;
  state.obsEditId = extra.obsId ?? null;      // observación a editar (null = alta nueva)
  state.scrollTo = extra.scrollTo || null;   // ancla a la que saltar tras renderizar (deep-link)
  // Cada solapa del pre-equipo fija su filtro de estado
  if (route === "pre-candidatos") state.preFiltro = "candidato";
  else if (route === "pre-seguimiento") state.preFiltro = "preequipo";
  else if (route === "pre-supervision" && !state.preFiltro) state.preFiltro = "candidato";
  $("#tabs").querySelectorAll("button").forEach((b) =>
    b.classList.toggle("active", b.dataset.route === route));
  render();
}

async function render() {
  const v = $("#view");
  v.style.opacity = "0";
  v.innerHTML = `<div class="card muted">Cargando…</div>`;
  try {
    if (state.route === "alumnos")      await viewAlumnos(v);
    else if (state.route === "alumno")  await viewFichaAlumno(v);
    else if (state.route === "nueva-obs") await viewNuevaObs(v);
    else if (state.route === "tablero") await viewTablero(v);
    else if (state.route === "verificaciones") await viewVerificaciones(v);
    else if (state.route === "config")  await viewConfig(v);
    else if (state.route === "pre-candidatos" || state.route === "pre-seguimiento" || state.route === "pre-supervision") await viewPreequipoLista(v);
    else if (state.route === "pre-alumno") await viewPreequipoFicha(v);
    else if (state.route === "pre-nueva-obs") await viewPreequipoNuevaObs(v);
  } catch (err) {
    console.error(err);
    v.innerHTML = `<div class="card"><b style="color:var(--rojo)">Ocurrió un error</b><p class="small muted">${esc(err.message || err)}</p></div>`;
  }
  requestAnimationFrame(() => {
    v.style.transition = "opacity .22s ease";
    v.style.opacity = "1";
  });
}

/* ============================================================
   VISTA: LISTA DE ALUMNOS
   ============================================================ */
async function viewAlumnos(v) {
  const esAdmin = state.profile.rol === "admin";

  if (!esAdmin && !state.profile.sede_id) {
    v.innerHTML = `<div class="card"><h3>Falta asignar tu sede</h3>
      <p class="muted">Tu usuario todavía no tiene una sede asignada. Pedile al administrador que te la asigne para poder cargar alumnos.</p></div>`;
    return;
  }

  // Trimestre en contexto: el admin elige; el coordinador usa el activo
  const selTrim = esAdmin ? state.trimestreSel : state.trimestreActivo;
  const nInvolved = selTrim ? sedesDeTrimestre(selTrim.id).length : state.sedes.length;
  const m = metasTrimestre(selTrim, nInvolved);
  const meta = esAdmin ? m.grupoAprob : m.sedeAprob;
  const metaTot = esAdmin ? m.grupoAlumnos : m.sedeAlumnos;

  let q = supa.from("alumno_estado").select("*").eq("activo", true).order("nombre");
  if (selTrim) q = q.eq("trimestre_id", selTrim.id);
  const [{ data: rows, error }] = await Promise.all([q, cargarNotificaciones()]);   // avisos al día para el globito 💬
  if (error) throw error;

  // estado de verificación por alumno (para el indicador de la lista)
  const { data: verifs } = await supa.from("verificaciones").select("alumno_id,estado");
  const vmap = {}; (verifs || []).forEach((x) => (vmap[x.alumno_id] = x.estado));

  // La sede de pruebas no cuenta en los KPIs oficiales
  const filasOf = rows.filter((r) => !esSedePrueba(r.sede_id));
  const aprob = filasOf.filter((r) => r.aprobado).length;
  const evaluados = filasOf.filter((r) => r.n_obs > 0).length;

  // Segmentos: 10 niños + 10 adultos por coordinador (la mitad de la meta de alumnos)
  const nNinos = filasOf.filter((r) => segmentoAlumno(r.actividad) === "nino").length;
  const nAdultos = filasOf.filter((r) => segmentoAlumno(r.actividad) === "adulto").length;
  const metaSeg = Math.round(metaTot / 2);

  // encabezado / filtros
  let filtro = "";
  if (esAdmin) {
    filtro = `<div class="row" style="margin-bottom:14px">
      <label class="field" style="margin:0"><span>Trimestre</span>
        <select id="f-trim"><option value="">Todos</option>
        ${state.trimestres.map((t) => `<option value="${t.id}" ${selTrim?.id === t.id ? "selected" : ""}>${esc(t.nombre)}${t.activo ? " (activo)" : ""}</option>`).join("")}
        </select></label>
      <label class="field" style="margin:0"><span>Sede</span>
        <select id="f-sede"><option value="">Todas</option>
        ${state.sedes.map((s) => `<option value="${s.id}">${esc(s.nombre)}</option>`).join("")}
        </select></label>
    </div>`;
  }
  const headerTrim = esAdmin ? "" : (state.trimestreActivo
    ? `<div class="chip" style="margin-bottom:10px">📅 ${esc(state.trimestreActivo.nombre)} · ${rangoTrim(state.trimestreActivo)}</div>`
    : `<div class="card small muted" style="margin-bottom:10px">Todavía no hay un trimestre activo. Podés cargar alumnos igual; pedile al administrador que cree el trimestre para fijar las metas.</div>`);

  v.innerHTML = `
    ${headerTrim}
    <div class="card">
      <div class="row" style="text-align:center">
        <div class="kpi"><div class="n">${filasOf.length}<span class="small muted">/${metaTot}</span></div><div class="l">Alumnos</div></div>
        <div class="kpi seg-adulto"><div class="n">${nAdultos}<span class="small muted">/${metaSeg}</span></div><div class="l">Adultos</div></div>
        <div class="kpi seg-nino"><div class="n">${nNinos}<span class="small muted">/${metaSeg}</span></div><div class="l">Niños</div></div>
        <div class="kpi"><div class="n">${evaluados}</div><div class="l">Con evaluación</div></div>
        <div class="kpi ${aprob >= meta ? "good" : "warn"}"><div class="n">${aprob}<span class="small muted">/${meta}</span></div><div class="l">Aprobados (meta ${meta})</div></div>
      </div>
    </div>
    ${esAdmin
      ? (state.sedePrueba ? `<button class="btn ghost block no-print" id="btn-nuevo-prueba" style="margin-bottom:14px">🧪 Nuevo alumno de prueba</button>` : "")
      : `<button class="btn primary block no-print" id="btn-nuevo-alumno" style="margin-bottom:14px">＋ Nuevo alumno</button>`}
    ${filtro}
    <div id="lista-alumnos"></div>`;

  if (!esAdmin) $("#btn-nuevo-alumno").addEventListener("click", () => {
    if (!state.trimestreActivo) {
      toast("No hay un trimestre activo. Pedile al administrador que active uno para poder cargar alumnos.", "err");
      return;
    }
    modalAlumno();
  });
  if (esAdmin && state.sedePrueba) $("#btn-nuevo-prueba").addEventListener("click", () => modalAlumno(null, { prueba: true }));
  if (esAdmin) $("#f-trim").addEventListener("change", (e) => {
    state.trimestreSel = state.trimestres.find((t) => String(t.id) === e.target.value) || null;
    render();
  });

  const boxAlumno = (r) => {
    const pct = r.mejor_pct ?? null;
    const okBar = r.aprobado ? "ok" : "";
    const seg = segmentoAlumno(r.actividad);
    const segClase = seg === "nino" ? "seg-nino" : seg === "adulto" ? "seg-adulto" : "";
    return `<div class="alumno ${segClase} ${r.aprobado ? "ap" : ""}" data-id="${r.alumno_id}">
      <div class="ava">${esc(iniciales(r.nombre))}</div>
      <div class="info">
        <b>${esc(r.nombre)}</b> ${globoMsj(noLeidosMsj("alumno_id", r.alumno_id))}
        <div class="small muted">${esAdmin ? (esSedePrueba(r.sede_id) ? "🧪 " : "") + esc(sedeNombre(r.sede_id)) + " · " : ""}${r.n_obs} obs. · ${badgeEstado(r)}${r.aprobado ? " " + badgeVerif(vmap[r.alumno_id]) : ""}</div>
        <div class="bar ${okBar}"><i style="width:${pct ?? 0}%"></i></div>
      </div>
      <div class="pct"><div class="n">${pct === null ? "—" : pct + "%"}</div>
        <div class="small muted">${r.objetivo != null ? "obj " + r.objetivo + "%" : ""}</div></div>
    </div>`;
  };

  const pintar = (lista) => {
    const cont = $("#lista-alumnos");
    if (!lista.length) { cont.innerHTML = `<div class="card muted">No hay alumnos cargados todavía.</div>`; return; }
    // Armamos por segmento: primero adultos, después niños, y al final los que no tienen actividad cargada
    const grupos = [
      { seg: "adulto", titulo: "🟦 Adultos", clase: "seg-adulto" },
      { seg: "nino",   titulo: "🟧 Niños",   clase: "seg-nino"   },
      { seg: null,     titulo: "Sin actividad asignada", clase: "" },
    ];
    cont.innerHTML = grupos.map((g) => {
      const items = lista.filter((r) => segmentoAlumno(r.actividad) === g.seg);
      if (!items.length) return "";
      return `<div class="seg-head ${g.clase}">${g.titulo} <span class="small muted">(${items.length})</span></div>
        ${items.map(boxAlumno).join("")}`;
    }).join("");
    cont.querySelectorAll(".alumno").forEach((el) =>
      el.addEventListener("click", () => navegar("alumno", { alumnoId: Number(el.dataset.id) })));
  };
  pintar(esAdmin ? filasOf : rows);   // por defecto el admin ve solo lo oficial; filtra a "Sede de pruebas" para ver los de testeo

  if (esAdmin) $("#f-sede").addEventListener("change", (e) => {
    const id = e.target.value;
    pintar(id ? rows.filter((r) => String(r.sede_id) === id) : filasOf);
  });
}

/* ---------- modal alta/edición de alumno ---------- */
function modalAlumno(alumno = null, opts = {}) {
  const editar = !!alumno;
  const admin = state.profile.rol === "admin";
  const prueba = !editar && admin && !!opts.prueba;   // admin creando alumno de testeo
  abrirModal(`
    <h3>${editar ? "Editar alumno" : (prueba ? "🧪 Nuevo alumno de prueba" : "Nuevo alumno")}</h3>
    ${prueba ? `<p class="small muted" style="margin-top:-6px">Se crea en la <b>Sede de pruebas</b>. No afecta las estadísticas oficiales.</p>` : ""}
    <label class="field"><span>Nombre y apellido *</span><input id="al-nombre" value="${esc(alumno?.nombre || "")}"></label>
    <div class="row">
      <label class="field"><span>Edad</span><input id="al-edad" type="number" min="2" max="99" value="${alumno?.edad ?? ""}"></label>
      <label class="field"><span>Actividad</span>
        <select id="al-actividad">
          <option value="">— Elegir —</option>
          ${opciones(ACTIVIDADES, alumno?.actividad)}
        </select></label>
    </div>
    <label class="field"><span>Asistencia por semana</span>
      <select id="al-asistencia">
        <option value="">— Elegir —</option>
        ${ASISTENCIA.map((n) => `<option value="${n}" ${Number(alumno?.asistencia_semanal) === n ? "selected" : ""}>${labelAsistencia(n)}</option>`).join("")}
      </select></label>
    ${(editar && admin) ? `<label class="field"><span>Trimestre (solo admin)</span>
      <select id="al-trimestre"><option value="">— Sin asignar —</option>
        ${state.trimestres.map((t) => `<option value="${t.id}" ${Number(alumno?.trimestre_id) === t.id ? "selected" : ""}>${esc(t.nombre)}${t.activo ? " (activo)" : ""}</option>`).join("")}
      </select></label>` : ""}
    <div class="modal-actions">
      <button class="btn ghost" id="al-cancel">Cancelar</button>
      <button class="btn primary" id="al-guardar">${editar ? "Guardar" : "Crear alumno"}</button>
    </div>
  `);
  $("#al-cancel").addEventListener("click", cerrarModal);
  $("#al-guardar").addEventListener("click", async () => {
    const nombre = $("#al-nombre").value.trim();
    if (!nombre) { toast("Poné el nombre del alumno", "err"); return; }
    const payload = {
      nombre,
      edad: $("#al-edad").value ? Number($("#al-edad").value) : null,
      actividad: $("#al-actividad").value || null,
      asistencia_semanal: $("#al-asistencia").value ? Number($("#al-asistencia").value) : null,
    };
    let error;
    if (editar) {
      if (admin && $("#al-trimestre")) payload.trimestre_id = $("#al-trimestre").value ? Number($("#al-trimestre").value) : null;
      ({ error } = await supa.from("alumnos").update(payload).eq("id", alumno.id));
    } else if (prueba) {
      // Alumno de testeo: va a la sede de pruebas, con el admin como responsable
      if (!state.sedePrueba) { toast("No existe la Sede de pruebas. Corré la migración 11.", "err"); return; }
      payload.sede_id = state.sedePrueba.id;
      payload.coordinador_id = state.profile.id;
      payload.trimestre_id = state.trimestreActivo?.id ?? null;
      ({ error } = await supa.from("alumnos").insert(payload));
    } else {
      payload.sede_id = state.profile.sede_id;
      payload.coordinador_id = state.profile.id;
      payload.trimestre_id = state.trimestreActivo?.id ?? null;
      ({ error } = await supa.from("alumnos").insert(payload));
    }
    if (error) { toast(error.message, "err"); return; }
    cerrarModal(); toast(editar ? "Alumno actualizado" : "Alumno creado", "ok");
    render();
  });
}

/* ============================================================
   VISTA: FICHA DE ALUMNO
   ============================================================ */
async function viewFichaAlumno(v) {
  const id = state.alumnoId;
  const [{ data: alumno, error: e1 }, { data: obs, error: e2 }] = await Promise.all([
    supa.from("alumnos").select("*").eq("id", id).single(),
    supa.from("observaciones").select("*").eq("alumno_id", id).order("fecha").order("creado"),
  ]);
  if (e1) throw e1; if (e2) throw e2;
  const est = estadoDeObservaciones(obs);
  const esCoord = state.profile.rol === "coordinador";
  const esAdmin = state.profile.rol === "admin";
  const gestor = esCoord || esAdmin;   // quién puede crear/editar/borrar (el admin puede corregir todo)

  // Verificación por video: se pide cuando el alumno está aprobado, pero si ya hay videos cargados
  // la tarjeta se muestra SIEMPRE (aunque el alumno haya dejado de figurar como aprobado),
  // así nunca queda una verificación pendiente que no se puede ver ni revisar.
  let verif = null, url1 = null, url2 = null;
  {
    const { data } = await supa.from("verificaciones").select("*").eq("alumno_id", id).maybeSingle();
    verif = data || null;
    if (verif) [url1, url2] = await Promise.all([urlFirmada(verif.video1_path), urlFirmada(verif.video2_path)]);
  }
  const conCierre = est.aprobado || !!verif;
  const verifCard = conCierre ? htmlVerificacion({ verif, esCoord, url1, url2, aprobado: est.aprobado }) : "";

  // Video inicial: disponible una vez que hay una primera observación
  let vi = null, urlVi = null;
  if (obs.length >= 1) {
    const { data } = await supa.from("video_inicial").select("*").eq("alumno_id", id).maybeSingle();
    vi = data || null;
    if (vi) urlVi = await urlFirmada(vi.video_path);
  }
  const inicialCard = obs.length >= 1 ? htmlVideoInicial({ vi, esCoord, url: urlVi }) : "";

  // Regla de video (trimestres desde marzo 2027): sin su video, la observación queda pendiente y no cuenta
  const exige = exigeVideo(alumno.trimestre_id);
  const faltaInicial = exige && obs.length > 0 && !videoOk(vi);
  const faltaCierre = exige && est.aprobado && !videoOk(verif);
  const aprobadoReal = est.aprobado && !faltaInicial && !faltaCierre;
  const iCierre = est.objetivo == null ? -1 : obs.findIndex((o, i) => i > 0 && Number(o.porcentaje) >= est.objetivo);
  const marcaPend = `<span class="badge falta-video">⏳ falta video</span>`;

  const filasObs = obs.map((o, i) => {
    const r = resumenMarcas(o.items);
    const objOk = est.objetivo != null && i > 0 && Number(o.porcentaje) >= est.objetivo;
    const pend = (i === 0 && faltaInicial) || (i === iCierre && faltaCierre);
    return `<tr>
      <td>${i === 0 ? "<b>1ª (base)</b>" : (i + 1) + "ª"}</td>
      <td>${fmtFecha(o.fecha)}</td>
      <td>${r.nl}/${r.pl}/${r.l}</td>
      <td><b>${o.porcentaje}%</b> ${objOk ? "✓" : ""} ${pend ? marcaPend : ""}</td>
      <td class="no-print" style="white-space:nowrap">
        <button class="btn ghost sm" data-ver="${o.id}">Ver</button>
        ${gestor ? `<button class="btn ghost sm" data-edit-obs="${o.id}" title="Editar observación">Editar</button>` : ""}
        ${gestor ? `<button class="btn ghost sm" data-del-obs="${o.id}" title="Eliminar observación" style="color:var(--rojo)">🗑</button>` : ""}
      </td>
    </tr>`;
  }).join("");

  v.innerHTML = `
    <button class="btn ghost sm no-print" id="btn-volver" style="margin-bottom:12px">← Volver</button>
    ${aprobadoReal ? `<div class="banner-aprobado">
      <span class="big">🎉 ¡OBJETIVO LOGRADO!</span>
      <span class="sub">Superó el objetivo de <b>${est.objetivo}%</b> (línea de base ${est.pctBase}% + ${METAS.saltoObjetivo} pts)</span>
    </div>` : ""}
    ${faltaInicial || faltaCierre ? `<div class="aviso-video no-print">
      <b>⏳ ${faltaCierre ? "Alcanzó el objetivo, pero falta el video de cierre" : "Falta el video inicial"}</b>
      <span>${faltaCierre ? "Todavía no cuenta como aprobado." : "La línea de base no cuenta hasta subirlo."}
        ${esCoord ? "Subilo desde la tarjeta de más abajo." : "Lo tiene que subir el coordinador."}
        ${(faltaCierre ? verif : vi)?.estado === "rechazado" ? "El video anterior fue rechazado: mirá el motivo en Mensajes." : ""}</span>
    </div>` : ""}
    <div class="card ${aprobadoReal ? "ficha-aprobado" : ""}" id="ficha">
      <div style="display:flex;gap:14px;align-items:center;margin-bottom:8px">
        <div class="ava" style="width:54px;height:54px;font-size:1.1rem">${esc(iniciales(alumno.nombre))}</div>
        <div style="flex:1">
          <h2 style="margin:0">${esc(alumno.nombre)}</h2>
          <div class="small muted">${alumno.edad ? alumno.edad + " años · " : ""}${esc(sedeNombre(alumno.sede_id))}</div>
          <div class="small muted">${[
            alumno.actividad,
            alumno.asistencia_semanal ? labelAsistencia(alumno.asistencia_semanal) + " por semana" : null,
          ].filter(Boolean).map(esc).join(" · ")}</div>
        </div>
        <div>${badgeEstado({ n_obs: obs.length, aprobado: aprobadoReal, alcanzo: est.aprobado, pendiente_video: faltaInicial || faltaCierre })}</div>
      </div>
      <div class="row" style="text-align:center;margin-top:6px">
        <div class="kpi"><div class="n">${est.pctBase ?? "—"}${est.pctBase != null ? "%" : ""}</div><div class="l">1ª observación</div></div>
        <div class="kpi"><div class="n">${est.objetivo ?? "—"}${est.objetivo != null ? "%" : ""}</div><div class="l">Objetivo (+${METAS.saltoObjetivo})</div></div>
        <div class="kpi ${aprobadoReal ? "good" : est.aprobado ? "warn" : ""}"><div class="n">${est.mejorPost ?? "—"}${est.mejorPost != null ? "%" : ""}</div><div class="l">Mejor posterior</div></div>
      </div>
    </div>

    ${inicialCard}

    ${verifCard}

    <div class="card">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <h3 style="margin:0;flex:1">Observaciones (${obs.length})</h3>
        ${gestor ? `<button class="btn agua sm no-print" id="btn-nueva-obs">＋ Nueva</button>` : ""}
      </div>
      ${obs.length ? `<div class="tabla-scroll"><table class="tbl"><thead><tr><th>#</th><th>Fecha</th><th>NL/PL/L</th><th>%</th><th class="no-print"></th></tr></thead><tbody>${filasObs}</tbody></table></div>`
        : `<p class="muted">Todavía no hay observaciones. ${esCoord ? "Cargá la primera para fijar la línea de base." : ""}</p>`}
    </div>

    <div id="chat-cont"></div>

    <div class="row no-print">
      <button class="btn ghost" id="btn-pdf">🖨️ Exportar PDF</button>
      ${gestor ? `<button class="btn ghost" id="btn-editar-al">✏️ Editar datos</button>` : ""}
    </div>
    ${gestor ? `<div class="no-print" style="margin-top:18px;text-align:center">
      <button class="btn danger sm" id="btn-del-al">🗑 Eliminar alumno</button>
    </div>` : ""}`;

  $("#btn-volver").addEventListener("click", () => navegar("alumnos"));
  $("#btn-pdf").addEventListener("click", () => window.print());
  if (gestor) {
    $("#btn-nueva-obs")?.addEventListener("click", () => navegar("nueva-obs", { alumnoId: id }));
    $("#btn-editar-al").addEventListener("click", () => modalAlumno(alumno));
    $("#btn-del-al").addEventListener("click", () => confirmar(
      `¿Eliminar a ${alumno.nombre}?`,
      `Se borrará el alumno y sus ${obs.length} observación(es). Esta acción no se puede deshacer.`,
      async () => {
        const { error } = await supa.from("alumnos").delete().eq("id", id);
        if (error) { toast(error.message, "err"); return; }
        cerrarModal(); toast("Alumno eliminado", "ok"); navegar("alumnos");
      }));
  }
  v.querySelectorAll("[data-ver]").forEach((b) =>
    b.addEventListener("click", () => modalVerObs(obs.find((o) => o.id == b.dataset.ver))));
  v.querySelectorAll("[data-edit-obs]").forEach((b) =>
    b.addEventListener("click", () => navegar("nueva-obs", { alumnoId: id, obsId: Number(b.dataset.editObs) })));
  v.querySelectorAll("[data-del-obs]").forEach((b) =>
    b.addEventListener("click", () => {
      const o = obs.find((x) => x.id == b.dataset.delObs);
      const esBase = obs[0]?.id === o.id;
      confirmar(
        `¿Eliminar la observación del ${fmtFecha(o.fecha)}?`,
        esBase && obs.length > 1
          ? "⚠️ Es la 1ª observación (línea de base). Si la borrás, la siguiente pasará a ser la base y se recalculará el objetivo."
          : "Esta acción no se puede deshacer.",
        async () => {
          const { error } = await supa.from("observaciones").delete().eq("id", o.id);
          if (error) { toast(error.message, "err"); return; }
          cerrarModal(); toast("Observación eliminada", "ok"); render();
        });
    }));

  if (conCierre) wireVerificacion(id, verif, esCoord);
  if (obs.length >= 1) wireVideoInicial(id, vi, esCoord);

  // Chat con el coordinador / admin, y deep-link si vengo de una notificación
  await montarChat($("#chat-cont"), { alumnoId: id });
  wireIrAlChat(v);
  saltarAncla();
}

/* ---------- verificación: HTML + eventos ---------- */
function htmlVerificacion({ verif, esCoord, url1, url2, aprobado = true }) {
  const estado = verif?.estado;
  const pide = esCoord && aprobado && (!verif || estado === "rechazado");   // el coordinador todavía tiene que subirlos
  const avisoNoAprobado = aprobado ? "" : `<p class="small" style="background:var(--amarillo-bg);color:var(--amarillo);padding:8px 10px;border-radius:10px;margin:8px 0 0">
    ⚠️ Este alumno <b>ya no figura como aprobado</b> (se modificaron sus observaciones), pero tiene videos de cierre cargados.</p>`;
  const borde = estado === "verificado" ? "var(--verde)" : estado === "pendiente" ? "var(--amarillo)"
    : estado === "rechazado" ? "var(--rojo)" : "var(--bucor)";
  const videos = (url1 || url2) ? `<div class="row" style="margin-top:8px">
    ${url1 ? `<video src="${url1}" controls preload="metadata" style="width:100%;border-radius:10px;background:#000"></video>` : `<div class="kpi muted">Falta video 1</div>`}
    ${url2 ? `<video src="${url2}" controls preload="metadata" style="width:100%;border-radius:10px;background:#000"></video>` : `<div class="kpi muted">Falta video 2</div>`}
  </div>` : "";

  let cuerpo;
  if (esCoord) {
    cuerpo = estado === "verificado"
      ? `<p class="small muted">✔ El administrador verificó los videos. ¡Trámite completo!</p>`
      : `${estado === "rechazado" ? `<p class="small" style="color:var(--rojo)">❌ <b>El administrador rechazó los videos.</b> <a href="#" class="ir-chat">Mirá el motivo en Mensajes ↓</a></p>` : ""}
         <p class="small muted">El alumno alcanzó el objetivo. Subí <b>2 videos cortos</b> (máx. 50 MB c/u) donde se lo vea nadando, para que el administrador verifique.</p>
         <label class="field"><span>Video 1</span><input type="file" id="vid1" accept="video/*"></label>
         <label class="field"><span>Video 2</span><input type="file" id="vid2" accept="video/*"></label>
         <button class="btn primary no-print" id="btn-subir-videos">${verif ? "Reemplazar videos" : "Subir videos"}</button>`;
  } else { // admin
    cuerpo = !verif
      ? `<p class="muted">El coordinador todavía no subió los videos.</p>`
      : estado === "verificado"
        ? `<p class="small" style="color:var(--verde)"><b>✔ Verificado.</b> Trámite completo.</p>`
        : `<p class="small muted" style="margin:10px 0 8px">El motivo o mensaje que dejes queda registrado en <b>Mensajes</b>, más abajo.</p>
           <div class="row no-print">
             <button class="btn primary" id="btn-verificar">✔ Verificar</button>
             <button class="btn danger" id="btn-rechazar">✖ Rechazar</button>
           </div>`;
  }

  return `<div class="card ${pide ? "card-accion" : ""}" id="card-cierre" style="border:2px solid ${borde}">
    ${pide ? `<div class="aviso-accion no-print">⚠️ Acción requerida</div>` : ""}
    <div style="display:flex;align-items:center;gap:10px">
      <h3 style="margin:0;flex:1">${pide ? "📹 ¡Faltan los videos de verificación!" : "📹 Verificación de cierre (2 videos)"}</h3>
      ${badgeVerif(estado)}
    </div>
    ${avisoNoAprobado}
    ${videos}
    ${cuerpo}
    ${verif ? `<div class="no-print" style="margin-top:10px;text-align:right"><button class="btn ghost sm" id="btn-eliminar-videos" style="color:var(--rojo)">🗑 Eliminar videos</button></div>` : ""}
  </div>`;
}

function wireVerificacion(id, verif, esCoord) {
  if (esCoord) {
    $("#btn-subir-videos")?.addEventListener("click", async () => {
      const f1 = $("#vid1").files[0], f2 = $("#vid2").files[0];
      if (!f1 || !f2) { toast("Tenés que elegir los 2 videos", "err"); return; }
      if (f1.size > MAX_VIDEO || f2.size > MAX_VIDEO) { toast("Cada video debe pesar menos de 50 MB", "err"); return; }
      const btn = $("#btn-subir-videos"); btn.disabled = true; btn.textContent = "Subiendo…";
      try {
        const sube = async (file, n) => {
          const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
          const path = `alumno_${id}/video${n}_${Date.now()}.${ext}`;
          const { error } = await supa.storage.from("verificaciones").upload(path, file, { upsert: true, contentType: file.type || "video/mp4" });
          if (error) throw error;
          return path;
        };
        const p1 = await sube(f1, 1), p2 = await sube(f2, 2);
        const { error } = await supa.from("verificaciones").upsert({
          alumno_id: id, video1_path: p1, video2_path: p2, estado: "pendiente",
          subido_por: state.profile.id, subido_en: new Date().toISOString(),
          comentario: null, revisado_por: null, revisado_en: null,
        });
        if (error) throw error;
        toast("Videos enviados para verificación", "ok"); render();
      } catch (err) {
        toast("Error al subir: " + (err.message || err), "err");
        btn.disabled = false; btn.textContent = "Subir videos";
      }
    });
  } else {
    $("#btn-verificar")?.addEventListener("click", () =>
      modalRevisionVideo({ tabla: "verificaciones", alumnoId: id, estado: "verificado", tipo: "cierre" }));
    $("#btn-rechazar")?.addEventListener("click", () =>
      modalRevisionVideo({ tabla: "verificaciones", alumnoId: id, estado: "rechazado", tipo: "cierre" }));
  }
  // Eliminar videos (coordinador y admin)
  $("#btn-eliminar-videos")?.addEventListener("click", () => confirmar(
    "¿Eliminar los videos?",
    "Se borran los videos cargados y su verificación. Para volver a tenerlos, el coordinador tendrá que subirlos de nuevo.",
    async () => {
      const paths = [verif?.video1_path, verif?.video2_path].filter(Boolean);
      if (paths.length) await supa.storage.from("verificaciones").remove(paths);
      const { error } = await supa.from("verificaciones").delete().eq("alumno_id", id);
      if (error) { toast(error.message, "err"); return; }
      cerrarModal(); toast("Videos eliminados", "ok"); render();
    }));
}

/* ---------- video inicial: HTML + eventos (espeja la verificación, 1 solo video) ---------- */
function htmlVideoInicial({ vi, esCoord, url }) {
  const estado = vi?.estado;
  const pide = esCoord && (!vi || estado === "rechazado");   // el coordinador todavía tiene que subirlo
  const borde = estado === "verificado" ? "var(--verde)" : estado === "pendiente" ? "var(--amarillo)"
    : estado === "rechazado" ? "var(--rojo)" : "var(--bucor)";
  const video = url ? `<div style="margin-top:8px"><video src="${url}" controls preload="metadata" style="width:100%;border-radius:10px;background:#000"></video></div>` : "";

  let cuerpo;
  if (esCoord) {
    cuerpo = estado === "verificado"
      ? `<p class="small muted">✔ El administrador verificó el video inicial. ¡Registro listo!</p>`
      : `${estado === "rechazado" ? `<p class="small" style="color:var(--rojo)">❌ <b>El administrador rechazó el video inicial.</b> <a href="#" class="ir-chat">Mirá el motivo en Mensajes ↓</a></p>` : ""}
         <p class="small muted">Registrá el <b>punto de partida</b> del alumno: subí <b>1 video corto</b> (máx. 50 MB) donde se vea su nivel inicial, para contrastarlo al lograr el objetivo.</p>
         <label class="field"><span>Video inicial</span><input type="file" id="vi-file" accept="video/*"></label>
         <button class="btn primary no-print" id="btn-subir-inicial">${vi ? "Reemplazar video" : "Subir video"}</button>`;
  } else { // admin
    cuerpo = !vi
      ? `<p class="muted">El coordinador todavía no subió el video inicial.</p>`
      : estado === "verificado"
        ? `<p class="small" style="color:var(--verde)"><b>✔ Verificado.</b> Registro listo.</p>`
        : `<p class="small muted" style="margin:10px 0 8px">El motivo o mensaje que dejes queda registrado en <b>Mensajes</b>, más abajo.</p>
           <div class="row no-print">
             <button class="btn primary" id="btn-vi-verificar">✔ Verificar</button>
             <button class="btn danger" id="btn-vi-rechazar">✖ Rechazar</button>
           </div>`;
  }

  return `<div class="card ${pide ? "card-accion" : ""}" id="card-inicial" style="border:2px solid ${borde}">
    ${pide ? `<div class="aviso-accion no-print">⚠️ Acción requerida</div>` : ""}
    <div style="display:flex;align-items:center;gap:10px">
      <h3 style="margin:0;flex:1">${pide ? "🎬 ¡Falta subir el video inicial!" : "🎬 Video inicial"}</h3>
      ${badgeVerif(estado)}
    </div>
    ${video}
    ${cuerpo}
    ${vi ? `<div class="no-print" style="margin-top:10px;text-align:right"><button class="btn ghost sm" id="btn-eliminar-inicial" style="color:var(--rojo)">🗑 Eliminar video</button></div>` : ""}
  </div>`;
}

function wireVideoInicial(id, vi, esCoord) {
  if (esCoord) {
    $("#btn-subir-inicial")?.addEventListener("click", async () => {
      const f = $("#vi-file").files[0];
      if (!f) { toast("Elegí el video inicial", "err"); return; }
      if (f.size > MAX_VIDEO) { toast("El video debe pesar menos de 50 MB", "err"); return; }
      const btn = $("#btn-subir-inicial"); btn.disabled = true; btn.textContent = "Subiendo…";
      try {
        const ext = (f.name.split(".").pop() || "mp4").toLowerCase();
        const path = `alumno_${id}/inicial_${Date.now()}.${ext}`;
        const { error: e1 } = await supa.storage.from("verificaciones").upload(path, f, { upsert: true, contentType: f.type || "video/mp4" });
        if (e1) throw e1;
        const { error } = await supa.from("video_inicial").upsert({
          alumno_id: id, video_path: path, estado: "pendiente",
          subido_por: state.profile.id, subido_en: new Date().toISOString(),
          comentario: null, revisado_por: null, revisado_en: null,
        });
        if (error) throw error;
        toast("Video inicial enviado para verificación", "ok"); render();
      } catch (err) {
        toast("Error al subir: " + (err.message || err), "err");
        btn.disabled = false; btn.textContent = "Subir video";
      }
    });
  } else {
    $("#btn-vi-verificar")?.addEventListener("click", () =>
      modalRevisionVideo({ tabla: "video_inicial", alumnoId: id, estado: "verificado", tipo: "inicial" }));
    $("#btn-vi-rechazar")?.addEventListener("click", () =>
      modalRevisionVideo({ tabla: "video_inicial", alumnoId: id, estado: "rechazado", tipo: "inicial" }));
  }
  // Eliminar video inicial (coordinador y admin)
  $("#btn-eliminar-inicial")?.addEventListener("click", () => confirmar(
    "¿Eliminar el video inicial?",
    "Se borra el video cargado. Para volver a tenerlo, hay que subirlo de nuevo.",
    async () => {
      if (vi?.video_path) await supa.storage.from("verificaciones").remove([vi.video_path]);
      const { error } = await supa.from("video_inicial").delete().eq("alumno_id", id);
      if (error) { toast(error.message, "err"); return; }
      cerrarModal(); toast("Video eliminado", "ok"); render();
    }));
}

/* ---------- ventanita para verificar (mensaje opcional) o rechazar (motivo obligatorio) ----------
   Cambia el estado del video y deja asentado el mensaje en el chat del alumno
   (el aviso al coordinador sale de ese mensaje). */
function modalRevisionVideo({ tabla, alumnoId, estado, tipo }) {
  const rechaza = estado === "rechazado";
  const que = tipo === "inicial" ? "el video inicial" : "los videos de cierre";
  abrirModal(`
    <h3>${rechaza ? "✖ Rechazar" : "✔ Verificar"} ${que}</h3>
    <label class="field"><span>${rechaza ? "Motivo del rechazo *" : "Mensaje para el coordinador (opcional)"}</span>
      <textarea id="rev-texto" placeholder="${rechaza ? "Contale qué hay que corregir…" : "Ej: ¡Muy buen trabajo!"}"></textarea></label>
    <p class="small muted" style="margin:0">Queda registrado en <b>Mensajes</b> y se le avisa al coordinador.</p>
    <div class="modal-actions">
      <button class="btn ghost" id="rev-cancel">Cancelar</button>
      <button class="btn ${rechaza ? "danger" : "primary"}" id="rev-ok">${rechaza ? "Rechazar" : "Verificar"}</button>
    </div>`);
  $("#rev-cancel").addEventListener("click", cerrarModal);
  $("#rev-ok").addEventListener("click", async () => {
    const texto = $("#rev-texto").value.trim();
    if (rechaza && !texto) { toast("Escribí el motivo del rechazo", "err"); return; }
    const btn = $("#rev-ok"); btn.disabled = true;
    const { data: cambiados, error } = await supa.from(tabla).update({
      estado, comentario: texto || null, revisado_por: state.profile.id, revisado_en: new Date().toISOString(),
    }).eq("alumno_id", alumnoId).select("alumno_id, estado");
    if (error) { toast(error.message, "err"); btn.disabled = false; return; }
    // Confirmamos que el cambio quedó guardado (si no, avisamos en lugar de seguir como si nada)
    if (!cambiados?.length || cambiados[0].estado !== estado) {
      toast("No se pudo guardar la revisión: el video ya no está o cambió. Recargá la página y probá de nuevo.", "err");
      btn.disabled = false; return;
    }
    const { error: e2 } = await supa.from("mensajes").insert({
      alumno_id: alumnoId, autor_id: state.profile.id, texto,
      etiqueta: (rechaza ? "rechazo_" : "verif_") + (tipo === "inicial" ? "inicial" : "cierre"),
    });
    cerrarModal();
    if (e2) toast("Se guardó la revisión, pero no el mensaje: " + e2.message, "err");
    else toast(rechaza ? "Rechazo enviado al coordinador" : "Verificación aprobada ✔", "ok");
    render();
  });
}

/* ============================================================
   MENSAJES · chat admin ↔ coordinador en la ficha de cada alumno
   (sedes) y de cada chico del pre-equipo
   ============================================================ */
const ETIQUETAS_MSJ = {
  rechazo_cierre:  "❌ Rechazo · Videos de cierre",
  rechazo_inicial: "❌ Rechazo · Video inicial",
  verif_cierre:    "✅ Verificado · Videos de cierre",
  verif_inicial:   "✅ Verificado · Video inicial",
  hist_cierre:     "📹 Comentario · Videos de cierre",
  hist_inicial:    "🎬 Comentario · Video inicial",
};

// Mensajes sin leer de un alumno (sale de las notificaciones del usuario)
const noLeidosMsj = (campo, id) =>
  state.notifs.filter((n) => !n.leida && n.tipo === "mensaje" && Number(n[campo]) === Number(id)).length;
const globoMsj = (n) => n ? `<span class="globo-msj" title="${n} mensaje(s) sin leer">💬 ${n}</span>` : "";

async function montarChat(cont, { alumnoId = null, preId = null }) {
  if (!cont) return;
  const campo = alumnoId ? "alumno_id" : "pre_alumno_id";
  const valor = alumnoId || preId;
  const esAdmin = state.profile.rol === "admin";

  const pintar = async () => {
    const { data, error } = await supa.from("mensajes").select("*").eq(campo, valor).order("creado");
    if (error) {
      cont.innerHTML = `<div class="card" id="chat-box"><h3 style="margin:0 0 4px">💬 Mensajes</h3>
        <p class="small muted" style="margin:0">No se pudieron cargar los mensajes: ${esc(error.message)}</p></div>`;
      return;
    }
    const msjs = data || [];
    const burbujas = msjs.length ? msjs.map((m) => {
      const mio = m.autor_id === state.profile.id;
      const tipo = (m.etiqueta || "").split("_")[0];   // rechazo | verif | hist
      return `<div class="msj ${mio ? "mio" : ""}">
        <div class="msj-burbuja">
          ${ETIQUETAS_MSJ[m.etiqueta] ? `<div class="msj-etiqueta ${tipo}">${ETIQUETAS_MSJ[m.etiqueta]}</div>` : ""}
          ${m.texto ? `<div class="msj-texto">${esc(m.texto)}</div>` : ""}
        </div>
        <div class="msj-meta">${esc(mio ? "Vos" : (m.autor_nombre || ""))}${!mio && m.autor_rol === "admin" ? " · Admin" : ""} · ${fmtCuando(m.creado)}
          ${(mio || esAdmin) ? `<button class="msj-borrar no-print" data-borrar-msj="${m.id}" title="Borrar mensaje">🗑</button>` : ""}</div>
      </div>`;
    }).join("") : `<p class="small muted" style="margin:0">Todavía no hay mensajes. Escribí el primero para acompañar el seguimiento.</p>`;

    cont.innerHTML = `<div class="card" id="chat-box">
      <h3 style="margin:0 0 4px">💬 Mensajes</h3>
      <p class="small muted" style="margin:0 0 10px">${esAdmin ? "Conversación con el coordinador a cargo." : "Conversación con el administrador."} Cada mensaje nuevo le llega como notificación a la otra parte.</p>
      <div class="chat-lista">${burbujas}</div>
      <div class="chat-escribir no-print">
        <textarea id="chat-texto" rows="2" placeholder="Escribí un mensaje…"></textarea>
        <button class="btn primary" id="chat-enviar">Enviar</button>
      </div>
    </div>`;
    const lista = cont.querySelector(".chat-lista");
    lista.scrollTop = lista.scrollHeight;   // muestra lo más reciente

    const enviar = async () => {
      const texto = $("#chat-texto").value.trim();
      if (!texto) return;
      const btn = $("#chat-enviar"); btn.disabled = true; btn.textContent = "Enviando…";
      const { error: e } = await supa.from("mensajes").insert({ [campo]: valor, autor_id: state.profile.id, texto });
      if (e) { toast(e.message, "err"); btn.disabled = false; btn.textContent = "Enviar"; return; }
      await pintar();
    };
    $("#chat-enviar").addEventListener("click", enviar);
    $("#chat-texto").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); enviar(); }
    });
    cont.querySelectorAll("[data-borrar-msj]").forEach((b) => b.addEventListener("click", () => confirmar(
      "¿Borrar este mensaje?", "Se elimina del historial. No se puede deshacer.",
      async () => {
        const { error: e } = await supa.from("mensajes").delete().eq("id", b.dataset.borrarMsj);
        if (e) { toast(e.message, "err"); return; }
        cerrarModal(); toast("Mensaje borrado", "ok"); await pintar();
      })));
  };

  await pintar();

  // Al abrir el chat, los avisos de mensajes de este alumno quedan leídos
  const pendientes = state.notifs.filter((n) => !n.leida && n.tipo === "mensaje" && Number(n[campo]) === Number(valor));
  if (pendientes.length) {
    await supa.from("notificaciones").update({ leida: true }).in("id", pendientes.map((n) => n.id));
    pendientes.forEach((n) => (n.leida = true));
    pintarCampana();
  }
}

// Enlaces "Mirá el motivo en Mensajes ↓" y deep-link desde una notificación
function wireIrAlChat(v) {
  v.querySelectorAll(".ir-chat").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    $("#chat-box")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}
function saltarAncla() {
  if (!state.scrollTo) return;
  const destino = state.scrollTo; state.scrollTo = null;
  requestAnimationFrame(() => {
    const elc = document.getElementById(destino);
    if (elc) {
      elc.scrollIntoView({ behavior: "smooth", block: "center" });
      elc.classList.add("flash");
      setTimeout(() => elc.classList.remove("flash"), 2600);
    }
  });
}

function modalVerObs(o) {
  const filas = RUBRICA.map((g) => `
    <div class="eval-grupo"><h4>${esc(g.cat)}</h4>
    ${g.items.map((it) => {
      const v = o.items[it.key];
      const val = VALORES.find((x) => x.v === v);
      return `<div class="eval-item"><span class="nm">${esc(it.label)}</span>
        <span class="badge ${val?.clase === "v-l" ? "ok" : val?.clase === "v-pl" ? "proc" : "sin"}">${val?.sigla || "—"}</span></div>`;
    }).join("")}</div>`).join("");
  const clase = [o.dia, o.horario ? o.horario + " hs" : null, o.instructor ? "Prof. " + o.instructor : null]
    .filter(Boolean).map(esc).join(" · ");
  abrirModal(`<h3>Observación · ${fmtFecha(o.fecha)}</h3>
    ${clase ? `<p class="muted small" style="margin:0 0 4px">${clase}</p>` : ""}
    <p class="muted small">Resultado: <b>${o.porcentaje}%</b> (total ${o.total} / ${TOTAL_ITEMS})</p>
    ${filas}
    ${o.notas ? `<div class="eval-grupo"><h4>Notas</h4><p style="white-space:pre-wrap;margin:0">${esc(o.notas)}</p></div>` : ""}
    <div class="modal-actions"><button class="btn primary" id="cerrar-ver">Cerrar</button></div>`);
  $("#cerrar-ver").addEventListener("click", cerrarModal);
}

/* ============================================================
   VISTA: NUEVA OBSERVACIÓN (carga con cálculo en vivo)
   ============================================================ */
// ---------- Borrador de la observación en curso ----------
// Se guarda en el celular a cada cambio. Si Android cierra la página (pasa al abrir la cámara
// o la galería), al volver se recupera tal cual: ítems, datos de la clase y videos ya subidos.
const borradorKey = () => "obs-borrador-" + (state.profile?.id || "");
function leerBorradorObs(vigenciaMs = 24 * 3600 * 1000) {
  try {
    const b = JSON.parse(localStorage.getItem(borradorKey()));
    return b && Date.now() - b.ts < vigenciaMs ? b : null;
  } catch (_) { return null; }
}
function guardarBorradorObs(b) {
  try { localStorage.setItem(borradorKey(), JSON.stringify({ ...b, ts: Date.now() })); } catch (_) {}
}
function borrarBorradorObs() { try { localStorage.removeItem(borradorKey()); } catch (_) {} }

// ---------- Grabar un video sin salir de la app ----------
// Abrir la app de cámara del celular puede hacer que Android cierre esta página y se pierda la carga.
// Por eso la cámara se abre acá adentro. Si el celular no lo permite, se usa la cámara del sistema (onFallback).
async function abrirGrabador({ titulo, onVideo, onFallback }) {
  const MAX_SEG = 60;
  const tipos = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  const mime = window.MediaRecorder ? tipos.find((t) => MediaRecorder.isTypeSupported?.(t)) : null;
  const div = document.createElement("div");
  div.className = "grabador";
  div.innerHTML = `
    <div class="grab-top"><b>${esc(titulo)}</b><button type="button" class="grab-x" aria-label="Cerrar la cámara">✕</button></div>
    <video class="grab-vista" playsinline muted autoplay></video>
    <div class="grab-msg"></div>
    <div class="grab-controles">
      <span class="grab-tiempo">0:00</span>
      <button type="button" class="grab-rec" aria-label="Empezar a grabar"></button>
      <span class="grab-hint">10 a 20 seg.</span>
    </div>
    <div class="grab-acciones" hidden>
      <button type="button" class="btn ghost" data-otra>↺ Volver a grabar</button>
      <button type="button" class="btn primary" data-usar>✓ Usar este video</button>
    </div>`;
  document.body.appendChild(div);
  const vista = div.querySelector(".grab-vista"), msg = div.querySelector(".grab-msg");
  const btnRec = div.querySelector(".grab-rec"), tiempo = div.querySelector(".grab-tiempo");
  const controles = div.querySelector(".grab-controles"), acciones = div.querySelector(".grab-acciones");
  let stream = null, rec = null, partes = [], blob = null, timer = null, url = null;

  const soltarUrl = () => { if (url) { URL.revokeObjectURL(url); url = null; } };
  const cerrar = () => {
    clearInterval(timer);
    try { if (rec && rec.state !== "inactive") { rec.onstop = null; rec.stop(); } } catch (_) {}
    stream?.getTracks().forEach((t) => t.stop());
    soltarUrl(); div.remove();
  };
  const fallar = (texto) => {
    controles.hidden = true; acciones.hidden = true;
    msg.innerHTML = `${esc(texto)}<br><button type="button" class="btn primary sm" data-fb style="margin-top:12px">Usar la cámara del celular</button>`;
    msg.querySelector("[data-fb]").addEventListener("click", () => { cerrar(); onFallback(); });
  };
  div.querySelector(".grab-x").addEventListener("click", cerrar);

  async function encender() {
    soltarUrl();
    vista.removeAttribute("src"); vista.controls = false; vista.muted = true;
    acciones.hidden = true; controles.hidden = false; btnRec.classList.remove("grabando"); tiempo.textContent = "0:00";
    if (!stream) {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    }
    vista.srcObject = stream;
    await vista.play().catch(() => {});
  }
  if (!mime || !navigator.mediaDevices?.getUserMedia) { fallar("Este celular no permite grabar dentro de la app."); return; }
  try { await encender(); }
  catch (e) {
    fallar(e?.name === "NotAllowedError"
      ? "No se dio permiso para usar la cámara. Podés habilitarlo en los permisos del navegador para esta página."
      : "No se pudo abrir la cámara.");
    return;
  }

  btnRec.addEventListener("click", () => {
    if (rec && rec.state === "recording") { rec.stop(); return; }
    partes = [];
    try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2500000 }); }
    catch (_) { fallar("No se pudo empezar a grabar."); return; }
    rec.ondataavailable = (e) => { if (e.data && e.data.size) partes.push(e.data); };
    rec.onstop = () => {
      clearInterval(timer);
      btnRec.classList.remove("grabando"); btnRec.setAttribute("aria-label", "Empezar a grabar");
      blob = new Blob(partes, { type: mime.split(";")[0] });
      url = URL.createObjectURL(blob);
      vista.srcObject = null; vista.src = url; vista.controls = true; vista.muted = false;
      controles.hidden = true; acciones.hidden = false;
    };
    rec.start(1000);
    const t0 = Date.now();
    btnRec.classList.add("grabando"); btnRec.setAttribute("aria-label", "Detener la grabación");
    timer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      tiempo.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      if (s >= MAX_SEG && rec.state === "recording") rec.stop();
    }, 250);
  });
  acciones.querySelector("[data-otra]").addEventListener("click", () => encender());
  acciones.querySelector("[data-usar]").addEventListener("click", () => {
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    const f = new File([blob], `grabacion.${ext}`, { type: blob.type });
    cerrar(); onVideo(f);
  });
}

// Sube un video al almacenamiento mostrando el avance (0 a 1). Devuelve la ruta guardada.
async function subirVideoConProgreso(path, file, onProgreso) {
  const { data: { session } } = await supa.auth.getSession();
  return new Promise((ok, ko) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${CFG.SUPABASE_URL}/storage/v1/object/verificaciones/${path}`);
    xhr.setRequestHeader("Authorization", "Bearer " + (session?.access_token || CFG.SUPABASE_ANON_KEY));
    xhr.setRequestHeader("apikey", CFG.SUPABASE_ANON_KEY);
    xhr.setRequestHeader("x-upsert", "true");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgreso(e.loaded / e.total); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? ok(path)
      : ko(new Error(`El servidor rechazó el video (${xhr.status})`));
    xhr.onerror = () => ko(new Error("Sin conexión"));
    const fd = new FormData();
    fd.append("cacheControl", "3600");
    fd.append("", file);
    xhr.send(fd);
  });
}

async function viewNuevaObs(v) {
  const id = state.alumnoId;
  const editId = state.obsEditId || null;
  const [{ data: alumno, error }, { data: prev }, { data: todas }, { data: vi }, { data: verif }] = await Promise.all([
    supa.from("alumnos").select("*").eq("id", id).single(),
    supa.from("observaciones").select("items,fecha,instructor,dia,horario").eq("alumno_id", id)
      .order("fecha", { ascending: false }).order("creado", { ascending: false }).limit(1).maybeSingle(),
    supa.from("observaciones").select("id,porcentaje").eq("alumno_id", id).order("fecha").order("creado"),
    supa.from("video_inicial").select("estado").eq("alumno_id", id).maybeSingle(),
    supa.from("verificaciones").select("estado").eq("alumno_id", id).maybeSingle(),
  ]);
  if (error) throw error;

  // ¿Esta observación necesita video? (solo en trimestres que lo exigen, desde marzo 2027)
  // - Si es la 1ª (línea de base): el video inicial.
  // - Si con este puntaje alcanza el objetivo: los 2 videos de cierre.
  const exige = exigeVideo(alumno.trimestre_id);
  const lista = todas || [];
  const esPrimera = editId ? lista[0]?.id === editId : lista.length === 0;
  const objetivo = esPrimera || !lista.length ? null : Math.min(100, Number(lista[0].porcentaje) + METAS.saltoObjetivo);
  const SLOTS = {
    ini: { titulo: "🎬 Video inicial", ayuda: "1 video corto donde se vea el nivel de partida del alumno.", archivo: "inicial" },
    c1:  { titulo: "📹 Video de cierre 1", ayuda: "Se tiene que ver al alumno nadando.", archivo: "video1" },
    c2:  { titulo: "📹 Video de cierre 2", ayuda: "Un segundo video, desde otro ángulo o momento.", archivo: "video2" },
  };
  const vids = {};
  Object.keys(SLOTS).forEach((k) => (vids[k] = { estado: "vacio", pct: 0, path: null, nombre: "", msg: "", file: null }));
  const requeridos = (pct) => {
    if (!exige) return [];
    if (esPrimera) return videoOk(vi) ? [] : ["ini"];
    return objetivo != null && pct >= objetivo && !videoOk(verif) ? ["c1", "c2"] : [];
  };

  // Modo edición: traemos la observación a editar
  let editObs = null;
  if (editId) {
    const { data } = await supa.from("observaciones").select("*").eq("id", editId).maybeSingle();
    editObs = data || null;
  }
  const fuente = editObs || prev;   // de dónde precargamos los ítems y la info de clase
  const marks = fuente?.items ? { ...fuente.items } : {};
  // ¿Hay un borrador de esta misma observación? (la página se cerró a mitad de la carga)
  const borr = leerBorradorObs();
  const recuperado = borr && borr.alumnoId === id && (borr.editId || null) === editId ? borr : null;
  if (recuperado) {
    Object.keys(marks).forEach((k) => delete marks[k]); Object.assign(marks, recuperado.marks || {});
    Object.entries(recuperado.vids || {}).forEach(([k, s]) => {   // videos que ya habían terminado de subirse
      if (vids[k] && s?.path) Object.assign(vids[k], { estado: "listo", path: s.path, nombre: s.nombre || "video", pct: 1 });
    });
  }
  let modificado = !!recuperado;   // recién se guarda un borrador cuando se cambió algo
  function persistir() {
    if (!modificado || !document.getElementById("obs-fecha")) return;
    const listos = {};
    Object.entries(vids).forEach(([k, s]) => { if (s.estado === "listo") listos[k] = { path: s.path, nombre: s.nombre }; });
    guardarBorradorObs({
      alumnoId: id, editId, marks, vids: listos,
      fecha: $("#obs-fecha").value, dia: $("#obs-dia").value, horario: $("#obs-horario").value,
      instructor: $("#obs-instructor").value, notas: $("#obs-notas").value,
    });
  }
  // El cartel de "memoria" solo tiene sentido en un alta nueva precargada
  const precargado = !editId && !!prev?.items && !recuperado;

  v.innerHTML = `
    <button class="btn ghost sm no-print" id="btn-cancelar" style="margin-bottom:12px">← Cancelar</button>
    <div class="card">
      <h3 style="margin:0">${editId ? "Editar observación" : "Nueva observación"}</h3>
      <div class="small muted">${esc(alumno.nombre)} · ${esc(sedeNombre(alumno.sede_id))}</div>
      <div class="row" style="margin-top:12px">
        <label class="field"><span>Fecha de la observación</span>
          <input type="date" id="obs-fecha" value="${editObs?.fecha || hoyISO()}" max="${hoyISO()}"></label>
        <label class="field"><span>Día</span>
          <select id="obs-dia"><option value="">— Elegir —</option>${opciones(DIAS, fuente?.dia)}</select></label>
        <label class="field"><span>Horario</span>
          <select id="obs-horario"><option value="">— Elegir —</option>${opciones(HORARIOS, fuente?.horario)}</select></label>
      </div>
      <label class="field"><span>Instructor/es</span>
        <input id="obs-instructor" value="${esc(fuente?.instructor || "")}" placeholder="Nombre del instructor a cargo"></label>
      ${recuperado ? `<p class="small" style="background:var(--verde-bg);color:var(--verde);padding:10px 12px;border-radius:10px">♻️ <b>Recuperamos lo que estabas cargando.</b> Revisá y seguí desde donde quedaste.</p>` : ""}
      ${editId
        ? `<p class="small" style="background:#fff4e8;color:#a85a12;padding:10px 12px;border-radius:10px">✏️ <b>Estás editando una observación ya cargada.</b> Modificá lo que necesites y guardá. El cambio queda registrado y se avisa por notificación.</p>`
        : precargado
        ? `<p class="small" style="background:var(--celeste);color:var(--oxford);padding:10px 12px;border-radius:10px">🧠 <b>Precargado</b> con la observación anterior. Subí solo los ítems que mejoraron (de NL→PL, PL→L). Revisá y guardá.</p>`
        : `<p class="small muted">Tocá <b>NL</b> (no logrado), <b>PL</b> (parcial) o <b>L</b> (logrado) en cada ítem. Se califican los 19.</p>`}
      <div id="rubrica"></div>
      <label class="field" style="margin-top:14px"><span>Notas (opcional)</span>
        <textarea id="obs-notas" placeholder="Comentarios o aclaraciones sobre esta observación…">${esc(editObs?.notas || "")}</textarea></label>
    </div>
    <div id="obs-videos"></div>
    <div class="eval-bar">
      <div class="res">
        <div class="small muted"><span id="res-cargados">0</span>/${TOTAL_ITEMS} ítems · NL <b id="r-nl">0</b> · PL <b id="r-pl">0</b> · L <b id="r-l">0</b></div>
        <div class="n"><span id="res-pct">0</span>% <span class="small muted">(total <span id="res-suma">0</span>)</span></div>
        <div class="obs-check" id="obs-check"></div>
      </div>
      <div class="eval-botones">
        <button class="btn ghost sm" id="btn-guardar-pend" hidden>Guardar sin video</button>
        <button class="btn primary" id="btn-guardar-obs" disabled>${editId ? "Guardar cambios" : "Guardar"}</button>
      </div>
    </div>`;

  const cont = $("#rubrica");
  cont.innerHTML = RUBRICA.map((g) => `
    <div class="eval-grupo"><h4>${esc(g.cat)}</h4>
      ${g.items.map((it) => `
        <div class="eval-item">
          <span class="nm">${esc(it.label)}</span>
          <span class="eval-opts">
            ${VALORES.map((val) => `<button class="opt ${val.clase}" data-key="${it.key}" data-v="${val.v}" title="${val.label}">${val.sigla}</button>`).join("")}
          </span>
        </div>`).join("")}
    </div>`).join("");

  // Datos de la clase recuperados del borrador, y autoguardado a cada cambio
  if (recuperado) {
    ["fecha", "dia", "horario", "instructor", "notas"].forEach((c) => {
      if (recuperado[c] != null) $("#obs-" + c).value = recuperado[c];
    });
  }
  ["obs-fecha", "obs-dia", "obs-horario", "obs-instructor", "obs-notas"].forEach((idCampo) =>
    $("#" + idCampo).addEventListener("input", () => { modificado = true; persistir(); }));

  // ---------- Videos dentro de la observación ----------
  let reqActual = [], reqClave = "";
  const mb = (bytes) => (bytes / 1048576).toFixed(0);
  function htmlSlot(k) {
    const s = vids[k], d = SLOTS[k];
    const elegir = `<div class="vslot-botones">
        <button type="button" class="btn primary sm" data-vgrabar="${k}">🎥 Grabar ahora</button>
        <button type="button" class="btn ghost sm" data-vgaleria="${k}">🖼 Elegir de la galería</button>
      </div>`;
    let cuerpo;
    if (s.estado === "subiendo") {
      cuerpo = `<div class="vbar"><i id="vbar-${k}" style="width:${Math.round(s.pct * 100)}%"></i></div>
        <div class="small muted" id="vtxt-${k}">Subiendo ${esc(s.nombre)}… ${Math.round(s.pct * 100)}%</div>`;
    } else if (s.estado === "listo") {
      cuerpo = `<div class="small vslot-ok">✓ ${esc(s.nombre)} subido</div>
        <button type="button" class="btn ghost sm" data-vcambiar="${k}">Cambiar video</button>`;
    } else if (s.estado === "error") {
      cuerpo = `<div class="small vslot-err">${esc(s.msg)}</div>
        ${s.file ? `<button type="button" class="btn ghost sm" data-vreintentar="${k}">↻ Reintentar</button>` : ""}${elegir}`;
    } else cuerpo = `<div class="small muted">${d.ayuda}</div>${elegir}`;
    return `<div class="vslot ${s.estado}">
      <div class="vslot-tit">${d.titulo}</div>${cuerpo}
      <input type="file" accept="video/*" capture="environment" hidden data-vinput-cam="${k}">
      <input type="file" accept="video/*" hidden data-vinput-gal="${k}">
    </div>`;
  }
  function pintarVideos() {
    const box = $("#obs-videos");
    if (!reqActual.length) { box.innerHTML = ""; return; }
    const cierre = reqActual.includes("c1");
    box.innerHTML = `<div class="card card-videos">
      <h3 style="margin:0 0 4px">${cierre ? "🎯 ¡Alcanza el objetivo! Faltan los videos de cierre" : "🎬 Video inicial de la línea de base"}</h3>
      <p class="small muted" style="margin:0 0 10px">${cierre
        ? "Con este puntaje el alumno llega a su objetivo. Para que cuente como aprobado, subí 2 videos cortos (10 a 20 segundos, máximo 50 MB cada uno)."
        : "Es la primera observación: para que cuente como línea de base, subí 1 video corto (10 a 20 segundos, máximo 50 MB)."}
        Podés seguir calificando mientras se sube.</p>
      <div class="vslots">${reqActual.map(htmlSlot).join("")}</div>
    </div>`;
    // "Grabar ahora": cámara dentro de la app (así Android no cierra la página); si no se puede, la del celular
    box.querySelectorAll("[data-vgrabar]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.vgrabar;
      modificado = true; persistir();   // por las dudas, antes de abrir la cámara queda todo guardado
      abrirGrabador({
        titulo: SLOTS[k].titulo,
        onVideo: (f) => subirSlot(k, f),
        onFallback: () => document.querySelector(`[data-vinput-cam="${k}"]`)?.click(),
      });
    }));
    const abrirGaleria = (k) => { modificado = true; persistir(); box.querySelector(`[data-vinput-gal="${k}"]`).click(); };
    box.querySelectorAll("[data-vgaleria]").forEach((b) => b.addEventListener("click", () => abrirGaleria(b.dataset.vgaleria)));
    box.querySelectorAll("[data-vcambiar]").forEach((b) => b.addEventListener("click", () => abrirGaleria(b.dataset.vcambiar)));
    box.querySelectorAll("[data-vreintentar]").forEach((b) => b.addEventListener("click", () => subirSlot(b.dataset.vreintentar, vids[b.dataset.vreintentar].file)));
    box.querySelectorAll("input[type=file]").forEach((inp) => inp.addEventListener("change", () => {
      const f = inp.files[0], k = inp.dataset.vinputCam || inp.dataset.vinputGal;
      if (f) subirSlot(k, f);
    }));
  }
  async function subirSlot(k, file) {
    const s = vids[k];
    if (file.size > MAX_VIDEO) {
      Object.assign(s, { estado: "error", file: null, msg: `El video pesa ${mb(file.size)} MB y el máximo es 50 MB. Grabá uno más corto (10 a 20 segundos alcanzan).` });
      pintarVideos(); refrescar(); return;
    }
    Object.assign(s, { estado: "subiendo", pct: 0, nombre: file.name || "video", file, msg: "" });
    pintarVideos(); refrescar();
    const ext = ((file.name || "").split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    const path = `alumno_${id}/${SLOTS[k].archivo}_${Date.now()}.${ext}`;
    try {
      await subirVideoConProgreso(path, file, (p) => {
        s.pct = p;
        const bar = document.getElementById("vbar-" + k), txt = document.getElementById("vtxt-" + k);
        if (bar) bar.style.width = Math.round(p * 100) + "%";
        if (txt) txt.textContent = `Subiendo ${s.nombre}… ${Math.round(p * 100)}%`;
        refrescarCheck();
      });
      Object.assign(s, { estado: "listo", path, pct: 1 });
      modificado = true; persistir();   // el video subido queda anotado en el borrador
    } catch (e) {
      Object.assign(s, { estado: "error", msg: `No se pudo subir (${e.message}). Revisá la conexión y reintentá, o guardá sin video y subilo después desde la ficha.` });
    }
    if (document.getElementById("obs-videos")) { pintarVideos(); refrescar(); }
  }
  const videosListos = () => reqActual.every((k) => vids[k].estado === "listo");
  const algunoSubiendo = () => reqActual.some((k) => vids[k].estado === "subiendo");
  function refrescarCheck() {
    const r = resumenMarcas(marks);
    const items = `<span class="${r.completo ? "ok" : ""}">${r.completo ? "✓" : "○"} ${r.cargados}/${TOTAL_ITEMS} ítems</span>`;
    const etiqueta = { ini: "Video inicial", c1: "Video 1", c2: "Video 2" };
    const vs = reqActual.map((k) => {
      const s = vids[k];
      if (s.estado === "listo") return `<span class="ok">✓ ${etiqueta[k]}</span>`;
      if (s.estado === "subiendo") return `<span>⏳ ${etiqueta[k]} ${Math.round(s.pct * 100)}%</span>`;
      return `<span class="falta">✗ Falta ${etiqueta[k].toLowerCase()}</span>`;
    });
    $("#obs-check").innerHTML = reqActual.length ? [items, ...vs].join(" · ") : "";
    const listo = r.completo && videosListos() && !algunoSubiendo();
    $("#btn-guardar-obs").disabled = !listo;
    $("#btn-guardar-pend").hidden = !(r.completo && reqActual.length && !videosListos() && !algunoSubiendo());
  }

  function refrescar() {
    const r = resumenMarcas(marks);
    $("#res-cargados").textContent = r.cargados;
    $("#r-nl").textContent = r.nl; $("#r-pl").textContent = r.pl; $("#r-l").textContent = r.l;
    $("#res-suma").textContent = r.suma; $("#res-pct").textContent = r.pct;
    // ¿Cambió lo que se exige? (ej: el puntaje cruzó el objetivo) → aparece o se va el paso de video
    reqActual = requeridos(r.pct);
    if (reqActual.join() !== reqClave) {
      reqClave = reqActual.join();
      pintarVideos();
      if (reqActual.includes("c1")) toast("🎯 Con este puntaje alcanza el objetivo: sumá los 2 videos de cierre", "ok");
    }
    refrescarCheck();
    persistir();
  }
  cont.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => {
    const key = b.dataset.key, val = Number(b.dataset.v);
    marks[key] = val;
    modificado = true;
    cont.querySelectorAll(`.opt[data-key="${key}"]`).forEach((x) =>
      x.classList.toggle("sel", Number(x.dataset.v) === val));
    refrescar();
  }));

  // Marcar visualmente los ítems precargados desde la observación anterior
  Object.entries(marks).forEach(([key, val]) => {
    cont.querySelectorAll(`.opt[data-key="${key}"]`).forEach((x) =>
      x.classList.toggle("sel", Number(x.dataset.v) === Number(val)));
  });
  refrescar();

  $("#btn-cancelar").addEventListener("click", () => { borrarBorradorObs(); navegar("alumno", { alumnoId: id }); });
  $("#btn-guardar-obs").addEventListener("click", () => guardar(false));
  // Guardar sin el video: queda "pendiente de video" y no cuenta hasta subirlo (se confirma antes)
  $("#btn-guardar-pend").addEventListener("click", () => {
    const cierre = reqActual.includes("c1");
    abrirModal(`<h3>¿Guardar sin el video?</h3>
      <p class="muted">La observación queda <b>pendiente de video</b>: se guarda, pero
        ${cierre ? "el alumno <b>no cuenta como aprobado</b>" : "la línea de base <b>no cuenta</b>"}
        hasta que subas ${cierre ? "los 2 videos de cierre" : "el video inicial"} desde la ficha del alumno.</p>
      <div class="modal-actions">
        <button class="btn ghost" id="pend-volver">Volver y subirlo</button>
        <button class="btn primary" id="pend-si">Guardar pendiente</button>
      </div>`);
    $("#pend-volver").addEventListener("click", cerrarModal);
    $("#pend-si").addEventListener("click", () => { cerrarModal(); guardar(true); });
  });

  async function guardar(sinVideo) {
    const r = resumenMarcas(marks);
    if (!r.completo) { toast("Faltan ítems por calificar", "err"); return; }
    if (!sinVideo && reqActual.length && !videosListos()) { toast("Faltan los videos de esta observación", "err"); return; }
    const btn = $("#btn-guardar-obs"), etiqueta = editId ? "Guardar cambios" : "Guardar";
    btn.disabled = true; btn.textContent = "Guardando…"; $("#btn-guardar-pend").hidden = true;
    const datos = {
      fecha: $("#obs-fecha").value || hoyISO(),
      items: marks,
      notas: $("#obs-notas").value.trim() || null,
      dia: $("#obs-dia").value || null,
      horario: $("#obs-horario").value || null,
      instructor: $("#obs-instructor").value.trim() || null,
    };
    let error;
    if (editId) {
      datos.editado_por = state.profile.id;
      datos.editado_en = new Date().toISOString();
      ({ error } = await supa.from("observaciones").update(datos).eq("id", editId));
    } else {
      datos.alumno_id = id;
      datos.creado_por = state.profile.id;
      ({ error } = await supa.from("observaciones").insert(datos));
    }
    if (error) { toast(error.message, "err"); btn.disabled = false; btn.textContent = etiqueta; refrescarCheck(); return; }

    // Videos subidos dentro del formulario → quedan para que el administrador los verifique
    let errVideo = null;
    if (!sinVideo && reqActual.length) {
      const base = { estado: "pendiente", subido_por: state.profile.id, subido_en: new Date().toISOString(),
        comentario: null, revisado_por: null, revisado_en: null };
      ({ error: errVideo } = reqActual.includes("ini")
        ? await supa.from("video_inicial").upsert({ alumno_id: id, video_path: vids.ini.path, ...base })
        : await supa.from("verificaciones").upsert({ alumno_id: id, video1_path: vids.c1.path, video2_path: vids.c2.path, ...base }));
    }
    borrarBorradorObs();   // la observación ya está guardada: el borrador no hace falta
    if (errVideo) toast("La observación se guardó, pero no el video: " + errVideo.message + ". Subilo desde la ficha del alumno.", "err");
    else if (sinVideo) toast(`Observación guardada (${r.pct}%) · pendiente de video: no cuenta hasta subirlo`, "ok");
    else toast(`${editId ? "Observación actualizada" : "Observación guardada"}: ${r.pct}%${reqActual.length ? " · videos enviados ✓" : ""}`, "ok");
    navegar("alumno", { alumnoId: id });
  }
}

/* ============================================================
   VISTA: TABLERO (admin)
   ============================================================ */
async function viewTablero(v) {
  const selTrim = state.trimestreSel;
  let q = supa.from("alumno_estado").select("*").eq("activo", true);
  if (selTrim) q = q.eq("trimestre_id", selTrim.id);
  const [{ data: rows, error: e1 }, { data: profs, error: e2 }] = await Promise.all([
    q, supa.from("profiles").select("*").eq("rol", "coordinador"),
  ]);
  if (e1) throw e1; if (e2) throw e2;

  // Excluimos la sede de pruebas de TODAS las estadísticas oficiales
  const filas = (rows || []).filter((r) => !esSedePrueba(r.sede_id));

  const involvedIds = selTrim ? sedesDeTrimestre(selTrim.id) : state.sedes.map((s) => s.id);
  const sedesInv = state.sedes.filter((s) => involvedIds.includes(s.id) && !s.es_prueba);
  const m = metasTrimestre(selTrim, sedesInv.length);

  const total = filas.length;
  const aprob = filas.filter((r) => r.aprobado).length;
  const evaluados = filas.filter((r) => r.n_obs > 0).length;
  const obsHechas = filas.reduce((n, r) => n + (r.n_obs || 0), 0);
  const pctCumpl = m.grupoAprob ? Math.round((aprob / m.grupoAprob) * 100) : 0;

  // Segmentos: 10 niños + 10 adultos por coordinador (la mitad de la meta)
  const nNinos = filas.filter((r) => segmentoAlumno(r.actividad) === "nino").length;
  const nAdultos = filas.filter((r) => segmentoAlumno(r.actividad) === "adulto").length;
  const metaSegGrupo = Math.round(m.grupoAlumnos / 2);
  const metaSegSede = Math.round(m.sedeAlumnos / 2);

  const porSede = sedesInv.map((s) => {
    const rs = rows.filter((r) => r.sede_id === s.id);
    const coord = profs.find((p) => p.sede_id === s.id);
    return { sede: s, n: rs.length, evaluados: rs.filter((r) => r.n_obs > 0).length,
             aprob: rs.filter((r) => r.aprobado).length, coord,
             adultos: rs.filter((r) => segmentoAlumno(r.actividad) === "adulto").length,
             ninos: rs.filter((r) => segmentoAlumno(r.actividad) === "nino").length };
  });

  const selector = `<label class="field" style="max-width:320px"><span>Trimestre</span>
    <select id="t-trim"><option value="">Todos los trimestres</option>
    ${state.trimestres.map((t) => `<option value="${t.id}" ${selTrim?.id === t.id ? "selected" : ""}>${esc(t.nombre)}${t.activo ? " (activo)" : ""}</option>`).join("")}
    </select></label>`;

  const obsKpi = selTrim?.cantidad_observaciones
    ? `<div class="kpi"><div class="n">${obsHechas}<span class="small muted">/${selTrim.cantidad_observaciones}</span></div><div class="l">Observaciones hechas</div></div>` : "";

  v.innerHTML = `
    <div class="card">
      ${selector}
      ${selTrim ? `<div class="small muted">📅 ${rangoTrim(selTrim)} · ${sedesInv.length} sede(s) · meta ${m.grupoAprob}/${m.grupoAlumnos} aprobados</div>` : `<div class="small muted">Mostrando todos los trimestres (metas por defecto).</div>`}
    </div>
    <div class="card">
      <h3>Resumen ${selTrim ? esc(selTrim.nombre) : "general"}</h3>
      <div class="row" style="text-align:center">
        <div class="kpi"><div class="n">${total}<span class="small muted">/${m.grupoAlumnos}</span></div><div class="l">Alumnos en seguimiento</div></div>
        <div class="kpi seg-adulto"><div class="n">${nAdultos}<span class="small muted">/${metaSegGrupo}</span></div><div class="l">Adultos</div></div>
        <div class="kpi seg-nino"><div class="n">${nNinos}<span class="small muted">/${metaSegGrupo}</span></div><div class="l">Niños</div></div>
        <div class="kpi"><div class="n">${evaluados}</div><div class="l">Con evaluación</div></div>
        ${obsKpi}
        <div class="kpi ${aprob >= m.grupoAprob ? "good" : "warn"}"><div class="n">${aprob}<span class="small muted">/${m.grupoAprob}</span></div><div class="l">Aprobados (meta ${m.grupoAprob})</div></div>
        <div class="kpi"><div class="n">${pctCumpl}%</div><div class="l">Cumplimiento</div></div>
      </div>
      <div class="bar ${aprob >= m.grupoAprob ? "ok" : ""}" style="margin-top:6px"><i style="width:${Math.min(100, pctCumpl)}%"></i></div>
    </div>

    <div class="card">
      <h3>Por sede / coordinador</h3>
      <div class="tabla-scroll"><table class="tbl">
        <thead><tr><th>Sede</th><th>Coordinador</th><th>Alumnos</th><th>Adultos</th><th>Niños</th><th>Eval.</th><th>Aprob.</th><th>Meta ${m.sedeAprob}</th></tr></thead>
        <tbody>
        ${porSede.map((p) => `<tr>
          <td><b>${esc(p.sede.nombre)}</b></td>
          <td>${esc(p.coord?.nombre || "—")}</td>
          <td>${p.n}/${m.sedeAlumnos}</td>
          <td>${p.adultos}/${metaSegSede}</td>
          <td>${p.ninos}/${metaSegSede}</td>
          <td>${p.evaluados}</td>
          <td><b>${p.aprob}</b></td>
          <td>${p.aprob >= m.sedeAprob
              ? '<span class="badge ok">✓ cumple</span>'
              : `<span class="badge proc">faltan ${Math.max(0, m.sedeAprob - p.aprob)}</span>`}</td>
        </tr>`).join("")}
        </tbody>
      </table></div>
    </div>`;

  $("#t-trim").addEventListener("change", (e) => {
    state.trimestreSel = state.trimestres.find((t) => String(t.id) === e.target.value) || null;
    render();
  });
}

/* ============================================================
   VISTA: VERIFICACIONES (admin)
   ============================================================ */
async function viewVerificaciones(v) {
  const [{ data: vc, error: e1 }, { data: vin }] = await Promise.all([
    supa.from("verificaciones").select("alumno_id, estado, subido_en, alumnos(nombre, sede_id)").order("subido_en", { ascending: true }),
    supa.from("video_inicial").select("alumno_id, estado, subido_en, alumnos(nombre, sede_id)").order("subido_en", { ascending: true }),
  ]);
  if (e1) throw e1;  // (vin puede venir vacío si aún no se corrió la migración 10)
  const all = [
    ...(vc || []).map((x) => ({ ...x, kind: "cierre" })),
    ...(vin || []).map((x) => ({ ...x, kind: "inicial" })),
  ];
  const pend = all.filter((x) => x.estado === "pendiente")
    .sort((a, b) => String(a.subido_en).localeCompare(String(b.subido_en)));
  const okN = all.filter((x) => x.estado === "verificado").length;
  const rechN = all.filter((x) => x.estado === "rechazado").length;

  const fila = (x) => `<div class="alumno" data-id="${x.alumno_id}" data-kind="${x.kind}">
    <div class="ava">${esc(iniciales(x.alumnos?.nombre))}</div>
    <div class="info"><b>${esc(x.alumnos?.nombre || "—")}</b>
      <div class="small muted">${x.kind === "inicial" ? "🎬 Video inicial" : "📹 Verificación de cierre"} · ${esc(sedeNombre(x.alumnos?.sede_id))} · enviado ${fmtFecha((x.subido_en || "").slice(0, 10))}</div></div>
    <button class="btn agua sm">Revisar →</button>
  </div>`;

  v.innerHTML = `
    <div class="card">
      <div class="row" style="text-align:center">
        <div class="kpi ${pend.length ? "warn" : ""}"><div class="n">${pend.length}</div><div class="l">A verificar</div></div>
        <div class="kpi good"><div class="n">${okN}</div><div class="l">Verificados</div></div>
        <div class="kpi"><div class="n">${rechN}</div><div class="l">Rechazados</div></div>
      </div>
    </div>
    <div class="card">
      <h3>Pendientes de verificación</h3>
      ${pend.length ? pend.map(fila).join("") : `<p class="muted">No hay videos pendientes de verificar. 🎉</p>`}
    </div>`;

  // "Revisar →" lleva directo a la tarjeta exacta (cierre o inicial) y la resalta
  v.querySelectorAll(".alumno").forEach((el) =>
    el.addEventListener("click", () => navegar("alumno", {
      alumnoId: Number(el.dataset.id),
      scrollTo: el.dataset.kind === "inicial" ? "card-inicial" : "card-cierre",
    })));
}

/* ============================================================
   VISTA: ADMINISTRACIÓN (admin)
   ============================================================ */
async function viewConfig(v) {
  const { data: profs, error } = await supa.from("profiles").select("*").order("rol");
  if (error) throw error;
  const coords = profs.filter((p) => p.rol === "coordinador" || p.rol === "preequipo");

  v.innerHTML = `
    <div id="card-preguntas-gota"></div>
    <div class="card">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <h3 style="margin:0;flex:1">Trimestres</h3>
        <button class="btn agua sm" id="btn-nuevo-trim">＋ Nuevo trimestre</button>
      </div>
      <p class="small muted">Cada trimestre define el período, las observaciones a realizar, las sedes involucradas y el objetivo (alumnos y mínimo de aprobados).</p>
      ${state.trimestres.length ? `<div class="tabla-scroll"><table class="tbl">
        <thead><tr><th>Nombre</th><th>Período</th><th>Sedes</th><th>Meta</th><th>Estado</th><th></th></tr></thead>
        <tbody>
        ${state.trimestres.map((t) => `<tr>
          <td><b>${esc(t.nombre)}</b></td>
          <td class="small">${rangoTrim(t)}</td>
          <td>${sedesDeTrimestre(t.id).length}</td>
          <td class="small">${t.meta_aprobados}/${t.meta_alumnos}</td>
          <td>${t.activo ? '<span class="badge ok">Activo</span>' : '<span class="badge sin">—</span>'}</td>
          <td style="white-space:nowrap">
            ${t.activo ? "" : `<button class="btn ghost sm" data-activar-trim="${t.id}">Activar</button>`}
            <button class="btn ghost sm" data-editar-trim="${t.id}">Editar</button>
            <button class="btn ghost sm" data-borrar-trim="${t.id}" style="color:var(--rojo)">🗑</button>
          </td>
        </tr>`).join("")}
        </tbody></table></div>`
        : `<p class="muted">No hay trimestres creados todavía. Creá el primero para empezar a evaluar con metas.</p>`}
    </div>

    <div class="card">
      <h3>Sedes</h3>
      <p class="small muted">Poné el nombre real de cada sede.</p>
      <div id="lista-sedes">
        ${state.sedes.map((s) => `
          <div class="row" style="align-items:flex-end;margin-bottom:8px">
            <label class="field" style="margin:0"><input data-sede="${s.id}" value="${esc(s.nombre)}"></label>
            <button class="btn ghost sm" data-guardar-sede="${s.id}" style="flex:none">Guardar</button>
          </div>`).join("")}
      </div>
    </div>

    <div class="card">
      <h3>Coordinadores</h3>
      <p class="small muted">Asigná nombre, rol y sede a cada usuario. Los usuarios se crean en Supabase → Authentication. La "Sede" solo aplica a los coordinadores de sede.</p>
      ${coords.length ? coords.map((c) => `
        <div style="margin-bottom:12px;border-bottom:1px solid var(--borde);padding-bottom:12px">
          <div class="row" style="align-items:flex-end">
            <label class="field" style="margin:0"><span>Nombre</span><input data-cnombre="${c.id}" value="${esc(c.nombre || "")}"></label>
            <label class="field" style="margin:0"><span>Rol</span>
              <select data-crol="${c.id}">
                <option value="coordinador" ${c.rol === "coordinador" ? "selected" : ""}>Coordinador de sede</option>
                <option value="preequipo" ${c.rol === "preequipo" ? "selected" : ""}>Coordinador de pre-equipo</option>
              </select></label>
          </div>
          <div class="row" style="align-items:flex-end;margin-top:8px">
            <label class="field" style="margin:0"><span>Sede (solo coord. de sede)</span>
              <select data-csede="${c.id}">
                <option value="">— Sin asignar —</option>
                ${sedesOficiales().map((s) => `<option value="${s.id}" ${s.id === c.sede_id ? "selected" : ""}>${esc(s.nombre)}</option>`).join("")}
              </select></label>
            <button class="btn ghost sm" data-guardar-coord="${c.id}" style="flex:none">Guardar</button>
          </div>
        </div>`).join("")
        : `<p class="muted">No hay coordinadores todavía. Creálos en Supabase → Authentication → Users.</p>`}
    </div>`;

  pintarPreguntasGota();

  v.querySelectorAll("[data-guardar-sede]").forEach((b) => b.addEventListener("click", async () => {
    const id = Number(b.dataset.guardarSede);
    const nombre = $(`[data-sede="${id}"]`).value.trim();
    if (!nombre) { toast("El nombre no puede quedar vacío", "err"); return; }
    const { error } = await supa.from("sedes").update({ nombre }).eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    state.sedes.find((s) => s.id === id).nombre = nombre;
    toast("Sede actualizada", "ok");
  }));

  v.querySelectorAll("[data-guardar-coord]").forEach((b) => b.addEventListener("click", async () => {
    const id = b.dataset.guardarCoord;
    const nombre = $(`[data-cnombre="${id}"]`).value.trim() || null;
    const rol = $(`[data-crol="${id}"]`).value;
    // El coordinador de pre-equipo no tiene sede
    const sede_id = rol === "preequipo" ? null
      : ($(`[data-csede="${id}"]`).value ? Number($(`[data-csede="${id}"]`).value) : null);
    const { error } = await supa.from("profiles").update({ nombre, rol, sede_id }).eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    toast("Usuario actualizado", "ok");
  }));

  // ----- Trimestres -----
  $("#btn-nuevo-trim").addEventListener("click", () => modalTrimestre());
  v.querySelectorAll("[data-editar-trim]").forEach((b) => b.addEventListener("click", () =>
    modalTrimestre(state.trimestres.find((t) => String(t.id) === b.dataset.editarTrim))));
  v.querySelectorAll("[data-activar-trim]").forEach((b) => b.addEventListener("click", async () => {
    const id = Number(b.dataset.activarTrim);
    await supa.from("trimestres").update({ activo: false }).neq("id", id);
    const { error } = await supa.from("trimestres").update({ activo: true }).eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    toast("Trimestre activado", "ok");
    await cargarContexto(); render();
  }));
  v.querySelectorAll("[data-borrar-trim]").forEach((b) => b.addEventListener("click", () => {
    const t = state.trimestres.find((x) => String(x.id) === b.dataset.borrarTrim);
    confirmar(`¿Eliminar el trimestre "${t.nombre}"?`,
      "Los alumnos cargados en este trimestre quedarán sin trimestre asignado (no se borran). Esta acción no se puede deshacer.",
      async () => {
        const { error } = await supa.from("trimestres").delete().eq("id", t.id);
        if (error) { toast(error.message, "err"); return; }
        cerrarModal(); toast("Trimestre eliminado", "ok");
        await cargarContexto(); render();
      });
  }));
}

/* ---------- Preguntas a Gota sin respuesta (solapa Admin.) ---------- */
// Lo que los usuarios le preguntaron a Gota y no supo contestar: sirve para sumar respuestas a gota-faq.js
async function pintarPreguntasGota() {
  const cont = document.getElementById("card-preguntas-gota");
  if (!cont) return;
  const { data, error } = await supa.from("gota_preguntas")
    .select("id, pregunta, creado, profiles(nombre)").eq("resuelta", false)
    .order("creado", { ascending: false }).limit(100);
  if (error) { cont.innerHTML = ""; return; }   // sin la migración 23 todavía: no se muestra
  cont.innerHTML = `<div class="card">
    <h3 style="margin:0 0 4px">Preguntas a Gota sin respuesta (${data.length})</h3>
    <p class="small muted" style="margin:0 0 10px">Lo que le preguntaron a Gota y no supo contestar. Sirve para sumar respuestas nuevas a su lista.</p>
    ${data.length ? data.map((p) => `<div class="alumno" style="cursor:default">
        <div class="info"><b>${esc(p.pregunta)}</b>
          <div class="small muted">${esc(p.profiles?.nombre || "—")} · ${fmtCuando(p.creado)}</div></div>
        <button class="btn ghost sm" data-preg-ok="${p.id}">✓ Resuelta</button>
      </div>`).join("")
      : `<p class="muted" style="margin:0">No hay preguntas pendientes.</p>`}
  </div>`;
  cont.querySelectorAll("[data-preg-ok]").forEach((b) => b.addEventListener("click", async () => {
    const { error: e } = await supa.from("gota_preguntas").update({ resuelta: true }).eq("id", b.dataset.pregOk);
    if (e) { toast(e.message, "err"); return; }
    toast("Pregunta marcada como resuelta", "ok");
    pintarPreguntasGota();
  }));
}

/* ---------- modal de alta/edición de trimestre ---------- */
function modalTrimestre(trim = null) {
  const editar = !!trim;
  const checked = editar ? sedesDeTrimestre(trim.id) : sedesOficiales().map((s) => s.id);
  abrirModal(`
    <h3>${editar ? "Editar trimestre" : "Nuevo trimestre"}</h3>
    <label class="field"><span>Nombre *</span><input id="t-nombre" placeholder="Ej: Trimestre 1 · 2026" value="${esc(trim?.nombre || "")}"></label>
    <div class="row">
      <label class="field"><span>Desde *</span><input type="date" id="t-ini" value="${trim?.fecha_inicio || ""}"></label>
      <label class="field"><span>Hasta *</span><input type="date" id="t-fin" value="${trim?.fecha_fin || ""}"></label>
    </div>
    <label class="field"><span>Observaciones a realizar en el trimestre</span><input type="number" id="t-obs" min="0" value="${trim?.cantidad_observaciones ?? 80}"></label>
    <div class="row">
      <label class="field"><span>Total de alumnos a observar</span><input type="number" id="t-malum" min="0" value="${trim?.meta_alumnos ?? 80}"></label>
      <label class="field"><span>Mínimo de aprobados (objetivo)</span><input type="number" id="t-maprob" min="0" value="${trim?.meta_aprobados ?? 72}"></label>
    </div>
    <div class="field"><span>Sedes / coordinadores involucrados</span>
      <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:6px">
        ${sedesOficiales().map((s) => `<label style="display:flex;align-items:center;gap:6px;font-weight:400">
          <input type="checkbox" class="t-sede" value="${s.id}" ${checked.includes(s.id) ? "checked" : ""} style="width:auto"> ${esc(s.nombre)}</label>`).join("")}
      </div>
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-weight:600">
      <input type="checkbox" id="t-activo" ${(trim?.activo || !editar) ? "checked" : ""} style="width:auto"> Marcar como trimestre activo</label>
    <label style="display:flex;align-items:flex-start;gap:8px;margin-top:8px;font-weight:600">
      <input type="checkbox" id="t-video" ${(editar ? trim?.exige_video : true) ? "checked" : ""} style="width:auto;margin-top:3px">
      <span>Exigir video para cerrar observaciones
        <span class="small muted" style="display:block;font-weight:400">La 1ª observación necesita el video inicial y la que alcanza el objetivo, los 2 de cierre. Sin video, no cuentan.</span></span></label>
    <div class="modal-actions">
      <button class="btn ghost" id="t-cancel">Cancelar</button>
      <button class="btn primary" id="t-guardar">${editar ? "Guardar" : "Crear trimestre"}</button>
    </div>`);
  $("#t-cancel").addEventListener("click", cerrarModal);
  $("#t-guardar").addEventListener("click", async () => {
    const nombre = $("#t-nombre").value.trim();
    const fi = $("#t-ini").value, ff = $("#t-fin").value;
    if (!nombre) { toast("Poné un nombre al trimestre", "err"); return; }
    if (!fi || !ff) { toast("Completá las fechas", "err"); return; }
    if (ff < fi) { toast("La fecha 'Hasta' no puede ser anterior a 'Desde'", "err"); return; }
    const activo = $("#t-activo").checked;
    const payload = {
      nombre, fecha_inicio: fi, fecha_fin: ff,
      cantidad_observaciones: Number($("#t-obs").value || 0),
      meta_alumnos: Number($("#t-malum").value || 0),
      meta_aprobados: Number($("#t-maprob").value || 0),
      activo,
      exige_video: $("#t-video").checked,
    };
    const sedesSel = [...document.querySelectorAll(".t-sede:checked")].map((x) => Number(x.value));

    let id = trim?.id, error;
    if (editar) {
      ({ error } = await supa.from("trimestres").update(payload).eq("id", id));
    } else {
      const res = await supa.from("trimestres").insert(payload).select().single();
      error = res.error; id = res.data?.id;
    }
    if (error) { toast(error.message, "err"); return; }
    // un solo trimestre activo a la vez
    if (activo && id) await supa.from("trimestres").update({ activo: false }).neq("id", id);
    // sincronizar sedes involucradas
    await supa.from("trimestre_sedes").delete().eq("trimestre_id", id);
    if (sedesSel.length) {
      await supa.from("trimestre_sedes").insert(sedesSel.map((sid) => ({ trimestre_id: id, sede_id: sid })));
    }
    cerrarModal(); toast(editar ? "Trimestre actualizado" : "Trimestre creado", "ok");
    await cargarContexto(); render();
  });
}

/* ============================================================
   SECCIÓN PRE-EQUIPO
   ============================================================ */
const preRubrica = (etapa) => (PREEQUIPO[etapa]?.rubrica) || [];
const preUmbral = (etapa) => PREEQUIPO[etapa]?.umbral ?? 100;
const preTotalItems = (etapa) => preRubrica(etapa).reduce((n, g) => n + g.items.length, 0);
// etapa de evaluación según el estado del chico
const etapaDeEstado = (estado) => estado === "candidato" ? "candidato" : "preequipo";

function preResumen(marks, etapa) {
  let nl = 0, pl = 0, l = 0, suma = 0, cargados = 0, total = 0;
  for (const g of preRubrica(etapa)) for (const it of g.items) {
    total++;
    const v = marks[it.key];
    if (v === undefined) continue;
    cargados++; suma += v;
    if (v === 0) nl++; else if (v === 0.5) pl++; else l++;
  }
  const pct = total ? Math.round((suma / total) * 1000) / 10 : 0;
  return { nl, pl, l, suma, cargados, total, pct, completo: total > 0 && cargados === total };
}

const PRE_ESTADOS = {
  candidato:  { label: "Candidato",         chip: "proc" },
  preequipo:  { label: "En el pre-equipo",  chip: "" },
  equipo:     { label: "Pasó al equipo ✅",  chip: "ok" },
  baja:       { label: "Baja",              chip: "sin" },
};
const badgePreEstado = (e) => `<span class="badge ${PRE_ESTADOS[e]?.chip || "sin"}">${PRE_ESTADOS[e]?.label || e}</span>`;

/* ---------- Lista (candidatos / pre-equipo / equipo / bajas) ---------- */
async function viewPreequipoLista(v) {
  const esAdmin = state.profile.rol === "admin";
  const filtro = state.preFiltro || "candidato";

  const [{ data: alumnos, error }] = await Promise.all([
    supa.from("preequipo_alumnos").select("*").order("nombre"),
    cargarNotificaciones(),   // avisos al día para el globito 💬
  ]);
  if (error) throw error;

  // % del mejor registro por alumno, en la etapa que le corresponde
  const ids = (alumnos || []).map((a) => a.id);
  let obsMap = {};
  if (ids.length) {
    const { data: obs } = await supa.from("preequipo_observaciones")
      .select("alumno_id, etapa, porcentaje").in("alumno_id", ids);
    (obs || []).forEach((o) => {
      (obsMap[o.alumno_id] = obsMap[o.alumno_id] || []).push(o);
    });
  }
  const mejorPct = (a) => {
    const et = etapaDeEstado(a.estado);
    const arr = (obsMap[a.id] || []).filter((o) => o.etapa === et).map((o) => Number(o.porcentaje));
    return arr.length ? Math.max(...arr) : null;
  };
  const cuenta = (e) => (alumnos || []).filter((a) => a.estado === e).length;

  const lista = (alumnos || []).filter((a) => a.estado === filtro);

  const seg = (val, txt) => `<button class="btn ${filtro === val ? "primary" : "ghost"} sm" data-seg="${val}">${txt} <b>${cuenta(val)}</b></button>`;

  v.innerHTML = `
    <div class="card">
      <div class="row" style="gap:6px">
        ${seg("candidato", "Candidatos")}
        ${seg("preequipo", "Pre-equipo")}
        ${seg("equipo", "Pasaron al equipo")}
        ${seg("baja", "Bajas")}
      </div>
    </div>
    ${(filtro === "candidato" && state.profile.rol === "preequipo")
      ? `<button class="btn primary block no-print" id="btn-nuevo-cand" style="margin-bottom:14px">＋ Nuevo candidato</button>` : ""}
    <div id="pre-lista"></div>`;

  const cont = $("#pre-lista");
  if (!lista.length) {
    cont.innerHTML = `<div class="card muted">No hay chicos en esta instancia.</div>`;
  } else {
    cont.innerHTML = lista.map((a) => {
      const et = etapaDeEstado(a.estado);
      const pct = mejorPct(a);
      const apto = pct != null && pct >= preUmbral(et);
      const marca = (a.estado === "candidato" && apto) ? `<span class="badge ok">✓ Apto para invitar</span>`
        : (a.estado === "preequipo" && apto) ? `<span class="badge ok">✓ Listo para el equipo</span>` : "";
      return `<div class="alumno" data-id="${a.id}">
        <div class="ava">${esc(iniciales(a.nombre))}</div>
        <div class="info"><b>${esc(a.nombre)}</b> ${globoMsj(noLeidosMsj("pre_alumno_id", a.id))}
          <div class="small muted">${a.edad ? a.edad + " años · " : ""}${(obsMap[a.id] || []).filter((o) => o.etapa === et).length} obs. ${marca}</div>
        </div>
        <div class="pct"><div class="n">${pct == null ? "—" : pct + "%"}</div>
          <div class="small muted">umbral ${preUmbral(et)}%</div></div>
      </div>`;
    }).join("");
    cont.querySelectorAll(".alumno").forEach((el) =>
      el.addEventListener("click", () => navegar("pre-alumno", { preId: Number(el.dataset.id) })));
  }

  v.querySelectorAll("[data-seg]").forEach((b) => b.addEventListener("click", () => {
    state.preFiltro = b.dataset.seg; render();
  }));
  $("#btn-nuevo-cand")?.addEventListener("click", () => modalPreAlumno());
}

/* ---------- Asistencia a entrenamientos (sábados) ---------- */
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

// Sábados desde la invitación (o el 1/1 del año en curso, lo que sea posterior) hasta el 31/dic del año en curso
function sabadosCalendario(fechaInvitacionISO) {
  const hoy = new Date();
  const anio = hoy.getFullYear();
  let inicio = new Date(anio, 0, 1);
  if (fechaInvitacionISO) {
    const [y, m, d] = fechaInvitacionISO.split("-").map(Number);
    const fi = new Date(y, m - 1, d);
    if (fi > inicio) inicio = fi;
  }
  const fin = new Date(anio, 11, 31);
  const cur = new Date(inicio);
  cur.setDate(cur.getDate() + ((6 - cur.getDay() + 7) % 7)); // primer sábado >= inicio
  const out = [];
  while (cur <= fin) { out.push(new Date(cur)); cur.setDate(cur.getDate() + 7); }
  return out;
}

const claseAsis = (e) => e === "p" ? "asis-p" : e === "a" ? "asis-a" : "";

function htmlAsistenciaPre(sabados, mapa) {
  const hoyISOv = hoyISO();
  const esPasado = (f) => f <= hoyISOv;   // incluye el sábado de hoy
  if (!sabados.length) return `<div class="card"><h3 style="margin:0 0 6px">🗓️ Asistencia a entrenamientos (sábados)</h3>
    <p class="muted small" style="margin:0">Todavía no hay sábados en el calendario de este año.</p></div>`;

  let cuerpo = "", mesActual = -1;
  sabados.forEach((d) => {
    if (d.getMonth() !== mesActual) {
      if (mesActual !== -1) cuerpo += `</div>`;
      mesActual = d.getMonth();
      cuerpo += `<div class="asis-mes">${MESES[mesActual]}</div><div class="asis-grid">`;
    }
    const f = isoLocal(d);
    const e = mapa[f];
    cuerpo += `<button class="asis-pill ${claseAsis(e)} ${esPasado(f) ? "" : "asis-fut"}" data-fecha="${f}">
      <span class="d">${d.getDate()}</span><span class="ic">${e === "p" ? "✓" : e === "a" ? "✗" : ""}</span></button>`;
  });
  cuerpo += `</div>`;

  const transcurridos = sabados.filter((d) => esPasado(isoLocal(d))).length;
  const asistio = sabados.filter((d) => esPasado(isoLocal(d)) && mapa[isoLocal(d)] === "p").length;
  const pct = transcurridos ? Math.round((asistio / transcurridos) * 100) : null;

  return `<div class="card">
    <h3 style="margin:0 0 4px">🗓️ Asistencia a entrenamientos (sábados)</h3>
    <div class="small" id="asis-contador">Asistió <b>${asistio}</b> de <b>${transcurridos}</b> sábado(s)${pct != null ? ` · <b>${pct}%</b>` : ""}</div>
    <div class="small muted" style="margin:6px 0 12px">Tocá cada sábado para marcar · 1 toque = presente ✓ · 2 = ausente ✗ · 3 = sin marcar</div>
    <div id="asis-lista">${cuerpo}</div>
  </div>`;
}

function wireAsistenciaPre(id, sabados) {
  const cont = document.getElementById("asis-lista");
  if (!cont) return;
  const hoyISOv = hoyISO();
  const esPasado = (f) => f <= hoyISOv;
  const recalcular = () => {
    const el = document.getElementById("asis-contador");
    if (!el) return;
    const transcurridos = sabados.filter((d) => esPasado(isoLocal(d))).length;
    let asistio = 0;
    cont.querySelectorAll(".asis-pill.asis-p").forEach((b) => { if (esPasado(b.dataset.fecha)) asistio++; });
    const pct = transcurridos ? Math.round((asistio / transcurridos) * 100) : null;
    el.innerHTML = `Asistió <b>${asistio}</b> de <b>${transcurridos}</b> sábado(s)${pct != null ? ` · <b>${pct}%</b>` : ""}`;
  };
  cont.querySelectorAll("[data-fecha]").forEach((btn) => btn.addEventListener("click", async () => {
    const f = btn.dataset.fecha;
    const actual = btn.classList.contains("asis-p") ? "p" : btn.classList.contains("asis-a") ? "a" : "";
    let op, next;
    if (actual === "") { next = "p"; op = supa.from("preequipo_asistencias").upsert({ alumno_id: id, fecha: f, presente: true }); }
    else if (actual === "p") { next = "a"; op = supa.from("preequipo_asistencias").upsert({ alumno_id: id, fecha: f, presente: false }); }
    else { next = ""; op = supa.from("preequipo_asistencias").delete().eq("alumno_id", id).eq("fecha", f); }
    btn.disabled = true;
    const { error } = await op;
    btn.disabled = false;
    if (error) { toast(error.message, "err"); return; }
    btn.classList.remove("asis-p", "asis-a");
    if (next) btn.classList.add(next === "p" ? "asis-p" : "asis-a");
    btn.querySelector(".ic").textContent = next === "p" ? "✓" : next === "a" ? "✗" : "";
    recalcular();
  }));
}

/* ---------- Ficha de un chico del pre-equipo ---------- */
async function viewPreequipoFicha(v) {
  const id = state.preId;
  const [{ data: a, error: e1 }, { data: obs, error: e2 }] = await Promise.all([
    supa.from("preequipo_alumnos").select("*").eq("id", id).single(),
    supa.from("preequipo_observaciones").select("*").eq("alumno_id", id).order("fecha").order("creado"),
  ]);
  if (e1) throw e1; if (e2) throw e2;

  // Asistencia a entrenamientos (sábados): solo mientras está en el pre-equipo
  let cardAsistencia = "", sabados = [];
  if (a.estado === "preequipo") {
    sabados = sabadosCalendario(a.fecha_invitacion);
    const { data: asis } = await supa.from("preequipo_asistencias").select("fecha, presente").eq("alumno_id", id);
    const mapa = {};
    (asis || []).forEach((r) => { mapa[r.fecha] = r.presente ? "p" : "a"; });
    cardAsistencia = htmlAsistenciaPre(sabados, mapa);
  }

  const et = etapaDeEstado(a.estado);
  const obsEtapa = (obs || []).filter((o) => o.etapa === et);
  const pct = obsEtapa.length ? Math.max(...obsEtapa.map((o) => Number(o.porcentaje))) : null;
  const umbral = preUmbral(et);
  const apto = pct != null && pct >= umbral;
  const activo = a.estado === "candidato" || a.estado === "preequipo";  // etapas con evaluación en curso

  const filas = obsEtapa.map((o, i) => `<tr>
    <td>${i + 1}ª</td><td>${fmtFecha(o.fecha)}</td><td><b>${o.porcentaje}%</b> ${Number(o.porcentaje) >= umbral ? "✓" : ""}</td>
    <td class="no-print" style="white-space:nowrap">
      <button class="btn ghost sm" data-verpre="${o.id}">Ver</button>
      <button class="btn ghost sm" data-delpre="${o.id}" title="Eliminar" style="color:var(--rojo)">🗑</button>
    </td></tr>`).join("");

  // Acciones según el estado
  let acciones = "";
  if (a.estado === "candidato") {
    acciones = `<button class="btn primary" id="btn-invitar">✅ Invitó y aceptó → pasar al Pre-equipo</button>
                <button class="btn ghost" id="btn-baja">Dar de baja</button>`;
  } else if (a.estado === "preequipo") {
    acciones = `<button class="btn primary" id="btn-a-equipo">🏆 Aceptó → pasó al Equipo oficial</button>
                <button class="btn ghost" id="btn-baja">Dar de baja</button>`;
  } else if (a.estado === "baja") {
    acciones = `<button class="btn ghost" id="btn-reactivar">Reactivar como candidato</button>`;
  }

  v.innerHTML = `
    <button class="btn ghost sm no-print" id="pre-volver" style="margin-bottom:12px">← Volver</button>
    ${a.estado === "equipo" ? `<div class="banner-aprobado"><span class="big">🏆 ¡PASÓ AL EQUIPO OFICIAL!</span>
      <span class="sub">Caso exitoso. Ya no está en observación del pre-equipo.</span></div>` : ""}
    <div class="card ${a.estado === "equipo" ? "ficha-aprobado" : ""}">
      <div style="display:flex;gap:14px;align-items:center">
        <div class="ava" style="width:54px;height:54px;font-size:1.1rem">${esc(iniciales(a.nombre))}</div>
        <div style="flex:1"><h2 style="margin:0">${esc(a.nombre)}</h2>
          <div class="small muted">${a.edad ? a.edad + " años · " : ""}${badgePreEstado(a.estado)}</div>
          <div class="small muted">${[
            a.sede_origen ? "Sede: " + a.sede_origen : null,
            (Array.isArray(a.dias) && a.dias.length) ? a.dias.join(", ") : null,
            a.horario ? a.horario + " hs" : null,
            a.instructor ? "Prof. " + a.instructor : null,
          ].filter(Boolean).map(esc).join(" · ")}</div>
        </div>
      </div>
      ${activo ? `<div class="row" style="text-align:center;margin-top:10px">
        <div class="kpi ${apto ? "good" : ""}"><div class="n">${pct == null ? "—" : pct + "%"}</div><div class="l">Mejor registro</div></div>
        <div class="kpi"><div class="n">${umbral}%</div><div class="l">Umbral de éxito</div></div>
      </div>
      ${apto ? `<p class="small" style="color:var(--verde);text-align:center;margin:8px 0 0"><b>${a.estado === "candidato" ? "Apto para invitar al pre-equipo." : "Listo para pasar al equipo oficial."}</b></p>` : ""}` : ""}
    </div>

    ${cardAsistencia}

    <div class="card">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <h3 style="margin:0;flex:1">${et === "candidato" ? "Evaluación de candidato" : "Seguimiento"} (${obsEtapa.length})</h3>
        ${activo ? `<button class="btn agua sm no-print" id="btn-pre-nueva">＋ Nueva</button>` : ""}
      </div>
      ${obsEtapa.length ? `<div class="tabla-scroll"><table class="tbl"><thead><tr><th>#</th><th>Fecha</th><th>%</th><th class="no-print"></th></tr></thead><tbody>${filas}</tbody></table></div>`
        : `<p class="muted">Todavía no hay observaciones en esta instancia.</p>`}
    </div>

    <div id="chat-cont"></div>

    ${acciones ?`<div class="card no-print"><div class="row">${acciones}</div></div>` : ""}
    <div class="no-print" style="text-align:center;margin-top:10px">
      <button class="btn ghost sm" id="btn-pre-editar">✏️ Editar datos</button>
      <button class="btn danger sm" id="btn-pre-eliminar">🗑 Eliminar</button>
    </div>`;

  if (a.estado === "preequipo") wireAsistenciaPre(id, sabados);

  $("#pre-volver").addEventListener("click", () => navegar(state.profile.rol === "admin" ? "pre-supervision" : (a.estado === "candidato" ? "pre-candidatos" : "pre-seguimiento")));
  $("#btn-pre-nueva")?.addEventListener("click", () => navegar("pre-nueva-obs", { preId: id }));
  $("#btn-pre-editar").addEventListener("click", () => modalPreAlumno(a));

  const cambiarEstado = async (campos, msg) => {
    const { error } = await supa.from("preequipo_alumnos").update(campos).eq("id", id);
    if (error) { toast(error.message, "err"); return; }
    toast(msg, "ok"); render();
  };
  $("#btn-invitar")?.addEventListener("click", () => confirmar(
    "Pasar al pre-equipo", `Confirmás que ${a.nombre} aceptó la invitación y pasa al pre-equipo?`,
    async () => { cerrarModal(); await cambiarEstado({ estado: "preequipo", fecha_invitacion: hoyISO() }, "¡Pasó al pre-equipo!"); }));
  $("#btn-a-equipo")?.addEventListener("click", () => confirmar(
    "Pasar al equipo oficial", `Confirmás que ${a.nombre} aceptó y pasa al Equipo oficial? Se cierra como caso exitoso.`,
    async () => { cerrarModal(); await cambiarEstado({ estado: "equipo", fecha_paso_equipo: hoyISO() }, "🏆 ¡Pasó al equipo!"); }));
  $("#btn-baja")?.addEventListener("click", () => confirmar(
    "Dar de baja", `Confirmás dar de baja a ${a.nombre}? (podés reactivarlo después)`,
    async () => { cerrarModal(); await cambiarEstado({ estado: "baja" }, "Dado de baja"); }));
  $("#btn-reactivar")?.addEventListener("click", async () => cambiarEstado({ estado: "candidato" }, "Reactivado como candidato"));
  $("#btn-pre-eliminar").addEventListener("click", () => confirmar(
    `¿Eliminar a ${a.nombre}?`, "Se borra el chico y todas sus observaciones. No se puede deshacer.",
    async () => {
      const { error } = await supa.from("preequipo_alumnos").delete().eq("id", id);
      if (error) { toast(error.message, "err"); return; }
      cerrarModal(); toast("Eliminado", "ok");
      navegar(state.profile.rol === "admin" ? "pre-supervision" : "pre-candidatos");
    }));

  v.querySelectorAll("[data-verpre]").forEach((b) =>
    b.addEventListener("click", () => modalVerPreObs(obs.find((o) => o.id == b.dataset.verpre))));
  v.querySelectorAll("[data-delpre]").forEach((b) => b.addEventListener("click", () => confirmar(
    "¿Eliminar la observación?", "No se puede deshacer.",
    async () => {
      const { error } = await supa.from("preequipo_observaciones").delete().eq("id", b.dataset.delpre);
      if (error) { toast(error.message, "err"); return; }
      cerrarModal(); toast("Observación eliminada", "ok"); render();
    })));

  // Chat con el coordinador de pre-equipo / admin, y deep-link si vengo de una notificación
  await montarChat($("#chat-cont"), { preId: id });
  saltarAncla();
}

function modalVerPreObs(o) {
  const filas = preRubrica(o.etapa).map((g) => `
    <div class="eval-grupo"><h4>${esc(g.cat)}</h4>
    ${g.items.map((it) => {
      const val = VALORES.find((x) => x.v === o.items[it.key]);
      return `<div class="eval-item"><span class="nm">${esc(it.label)}</span>
        <span class="badge ${val?.clase === "v-l" ? "ok" : val?.clase === "v-pl" ? "proc" : "sin"}">${val?.sigla || "—"}</span></div>`;
    }).join("")}</div>`).join("");
  abrirModal(`<h3>Observación · ${fmtFecha(o.fecha)}</h3>
    <p class="muted small">Resultado: <b>${o.porcentaje}%</b></p>
    ${filas}
    ${o.notas ? `<div class="eval-grupo"><h4>Notas</h4><p style="white-space:pre-wrap;margin:0">${esc(o.notas)}</p></div>` : ""}
    <div class="modal-actions"><button class="btn primary" id="cerrar-verpre">Cerrar</button></div>`);
  $("#cerrar-verpre").addEventListener("click", cerrarModal);
}

/* ---------- Nueva observación de pre-equipo ---------- */
async function viewPreequipoNuevaObs(v) {
  const id = state.preId;
  const { data: a, error } = await supa.from("preequipo_alumnos").select("*").eq("id", id).single();
  if (error) throw error;
  const etapa = etapaDeEstado(a.estado);
  const total = preTotalItems(etapa);

  const { data: prev } = await supa.from("preequipo_observaciones").select("items")
    .eq("alumno_id", id).eq("etapa", etapa).order("fecha", { ascending: false }).order("creado", { ascending: false }).limit(1).maybeSingle();
  const marks = prev?.items ? { ...prev.items } : {};

  v.innerHTML = `
    <button class="btn ghost sm no-print" id="pre-cancelar" style="margin-bottom:12px">← Cancelar</button>
    <div class="card">
      <h3 style="margin:0">Nueva observación · ${etapa === "candidato" ? "Candidato" : "Seguimiento"}</h3>
      <div class="small muted">${esc(a.nombre)}</div>
      <label class="field" style="margin-top:12px;max-width:220px"><span>Fecha</span>
        <input type="date" id="pre-fecha" value="${hoyISO()}" max="${hoyISO()}"></label>
      ${total === 0 ? `<p class="small" style="background:var(--amarillo-bg);color:var(--amarillo);padding:10px 12px;border-radius:10px">⚠️ Esta rúbrica todavía no tiene ítems definidos. Cargalos en <b>config.js</b> para poder evaluar.</p>` : ""}
      <div id="pre-rubrica"></div>
      <label class="field" style="margin-top:14px"><span>Notas (opcional)</span><textarea id="pre-notas"></textarea></label>
    </div>
    <div class="eval-bar">
      <div class="res"><div class="small muted"><span id="pre-cargados">0</span>/${total} ítems</div>
        <div class="n"><span id="pre-pct">0</span>%</div></div>
      <button class="btn primary" id="pre-guardar" disabled>Guardar</button>
    </div>`;

  const cont = $("#pre-rubrica");
  cont.innerHTML = preRubrica(etapa).map((g) => `
    <div class="eval-grupo"><h4>${esc(g.cat)}</h4>
      ${g.items.map((it) => `<div class="eval-item"><span class="nm">${esc(it.label)}</span>
        <span class="eval-opts">${VALORES.map((val) => `<button class="opt ${val.clase}" data-key="${it.key}" data-v="${val.v}" title="${val.label}">${val.sigla}</button>`).join("")}</span>
      </div>`).join("")}
    </div>`).join("");

  const refrescar = () => {
    const r = preResumen(marks, etapa);
    $("#pre-cargados").textContent = r.cargados; $("#pre-pct").textContent = r.pct;
    $("#pre-guardar").disabled = !r.completo;
  };
  cont.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => {
    const key = b.dataset.key, val = Number(b.dataset.v);
    marks[key] = val;
    cont.querySelectorAll(`.opt[data-key="${key}"]`).forEach((x) => x.classList.toggle("sel", Number(x.dataset.v) === val));
    refrescar();
  }));
  Object.entries(marks).forEach(([key, val]) =>
    cont.querySelectorAll(`.opt[data-key="${key}"]`).forEach((x) => x.classList.toggle("sel", Number(x.dataset.v) === Number(val))));
  refrescar();

  $("#pre-cancelar").addEventListener("click", () => navegar("pre-alumno", { preId: id }));
  $("#pre-guardar").addEventListener("click", async () => {
    const r = preResumen(marks, etapa);
    if (!r.completo) { toast("Faltan ítems por calificar", "err"); return; }
    const btn = $("#pre-guardar"); btn.disabled = true; btn.textContent = "Guardando…";
    const { error } = await supa.from("preequipo_observaciones").insert({
      alumno_id: id, etapa, fecha: $("#pre-fecha").value || hoyISO(),
      items: marks, notas: $("#pre-notas").value.trim() || null, creado_por: state.profile.id,
    });
    if (error) { toast(error.message, "err"); btn.disabled = false; btn.textContent = "Guardar"; return; }
    toast(`Observación guardada: ${r.pct}%`, "ok");
    navegar("pre-alumno", { preId: id });
  });
}

/* ---------- Alta / edición de chico del pre-equipo ---------- */
function modalPreAlumno(a = null) {
  const editar = !!a;
  const diasSel = Array.isArray(a?.dias) ? a.dias : [];
  abrirModal(`
    <h3>${editar ? "Editar" : "Nuevo candidato"}</h3>
    <label class="field"><span>Nombre y apellido *</span><input id="pa-nombre" value="${esc(a?.nombre || "")}"></label>
    <div class="row">
      <label class="field" style="margin:0"><span>Edad</span><input id="pa-edad" type="number" min="4" max="18" value="${a?.edad ?? ""}"></label>
      <label class="field" style="margin:0"><span>Sede de origen</span>
        <select id="pa-sede"><option value="">— Elegir —</option>${opciones(PRE_SEDES, a?.sede_origen)}</select></label>
    </div>
    <div class="field"><span>Días de asistencia</span>
      <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:4px">
        ${PRE_DIAS.map((d) => `<label style="display:flex;align-items:center;gap:6px;font-weight:400">
          <input type="checkbox" class="pa-dia" value="${esc(d)}" ${diasSel.includes(d) ? "checked" : ""} style="width:auto"> ${esc(d)}</label>`).join("")}
      </div>
    </div>
    <div class="row">
      <label class="field" style="margin:0"><span>Horario</span>
        <select id="pa-horario"><option value="">— Elegir —</option>${opciones(PRE_HORARIOS, a?.horario)}</select></label>
      <label class="field" style="margin:0"><span>Instructor a cargo</span><input id="pa-instructor" value="${esc(a?.instructor || "")}"></label>
    </div>
    <div class="modal-actions">
      <button class="btn ghost" id="pa-cancel">Cancelar</button>
      <button class="btn primary" id="pa-guardar">${editar ? "Guardar" : "Crear candidato"}</button>
    </div>`);
  $("#pa-cancel").addEventListener("click", cerrarModal);
  $("#pa-guardar").addEventListener("click", async () => {
    const nombre = $("#pa-nombre").value.trim();
    if (!nombre) { toast("Poné el nombre", "err"); return; }
    const dias = [...document.querySelectorAll(".pa-dia:checked")].map((x) => x.value);
    const payload = {
      nombre,
      edad: $("#pa-edad").value ? Number($("#pa-edad").value) : null,
      sede_origen: $("#pa-sede").value || null,
      dias: dias.length ? dias : null,
      horario: $("#pa-horario").value || null,
      instructor: $("#pa-instructor").value.trim() || null,
    };
    let error;
    if (editar) {
      ({ error } = await supa.from("preequipo_alumnos").update(payload).eq("id", a.id));
    } else {
      payload.coordinador_id = state.profile.id;
      payload.trimestre_id = state.trimestreActivo?.id ?? null;
      ({ error } = await supa.from("preequipo_alumnos").insert(payload));
    }
    if (error) { toast(error.message, "err"); return; }
    cerrarModal(); toast(editar ? "Actualizado" : "Candidato creado", "ok"); render();
  });
}

/* ============================================================
   MODALES
   ============================================================ */
function abrirModal(html) {
  $("#modal-root").innerHTML = `<div class="modal-bg"><div class="modal">${html}</div></div>`;
  const bg = $("#modal-root .modal-bg");
  // En el celular, el mismo toque que abre el modal puede volver a dispararse sobre el
  // fondo recién creado ("ghost click") y cerrarlo al instante. Por eso habilitamos el
  // cierre-al-tocar-afuera recién después de un breve margen.
  setTimeout(() => {
    bg.addEventListener("click", (e) => { if (e.target === bg) cerrarModal(); });
  }, 350);
}
function cerrarModal() { $("#modal-root").innerHTML = ""; }

function confirmar(titulo, mensaje, onSi) {
  abrirModal(`<h3>${esc(titulo)}</h3>
    <p class="muted">${esc(mensaje)}</p>
    <div class="modal-actions">
      <button class="btn ghost" id="cf-no">Cancelar</button>
      <button class="btn danger" id="cf-si">Eliminar</button>
    </div>`);
  $("#cf-no").addEventListener("click", cerrarModal);
  $("#cf-si").addEventListener("click", onSi);
}
