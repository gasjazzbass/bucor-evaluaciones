/* ============================================================
   GOTA · asistente de los coordinadores (y del administrador)
   ------------------------------------------------------------
   Bot basado en reglas: lee los datos que ya tiene la app y arma
   avisos, recordatorios y consejos. No usa IA ni guarda nada nuevo.
   Usa las funciones y el estado de app.js (state, supa, navegar…).
   ============================================================ */
(() => {
  // ---------- Parámetros de las reglas (se pueden ajustar) ----------
  const DIAS_SIN_OBSERVAR = 15;   // avisa si un alumno lleva estos días o más sin observar
  const PTS_CERCA = 10;           // "cerca del objetivo" = le faltan estos puntos o menos
  const MAX_CHIPS = 8;            // alumnos que se muestran por aviso (el resto, "+N más")
  const REFRESCO_MS = 5 * 60 * 1000;

  // Consejos de trabajo según la categoría de la rúbrica donde flojea el grupo
  const CONSEJOS = {
    "Inmersiones": "Jugá a buscar objetos en el fondo bajo y a hacer burbujas con la cara en el agua. Sumá tiempo y profundidad de a poco.",
    "Zambullidas": "Arrancá sentados en el borde, después en cuclillas y recién ahí de pie. Usá un aro o una colchoneta como objetivo de entrada.",
    "Flotación": "Usá tablas o fideos y retiralos de a poco. Proponé la \"estrella de mar\" boca abajo y boca arriba, y cambios de posición con ayuda.",
    "Estilo Perrito": "Recorridos cortos con un objetivo a la vista (un compañero, una pelota) y alargá la distancia de a poco. Trabajá sacar la cara para respirar.",
    "Habilidades Complementarias": "Armá circuitos combinados: largada desde el borde, deslizamiento en flecha y buceo por debajo de un aro o de la corchera.",
    "Estilos · Crol": "Separá las partes: patada con tabla, brazada con pull-buoy y después combinadas. Para la respiración, series de 3 brazadas y 1 respiración lateral.",
    "Estilos · Espalda": "Patada con la tabla sobre el pecho y la cadera alta. Después un brazo por vez, mirando al techo.",
    "Estilos · Pecho": "Patada con tabla o tomados del borde: \"talones a la cola, abrir y juntar\". Marcá la pausa con un deslizamiento en flecha.",
    "Estilos · Mariposa": "Ondulaciones (delfín) primero sin brazos, con aletas si hay. Después sumá un brazo por vez.",
  };

  // ---------- Avatar: una esfera de agua con ojos de tinta ----------
  // Ánimo según las reglas → expresión de los ojos
  const EXPRESION = { feliz: "tranquila", fiesta: "feliz", preocupada: "preocupada", pensando: "pensando" };
  // Versión quieta, para el encabezado del panel
  function esferaHTML(mood = "feliz") {
    return `<span class="gota-esfera e-${EXPRESION[mood] || "tranquila"}" aria-hidden="true">
      <span class="piel"></span><span class="ojos"><span class="ojo izq"></span><span class="ojo der"></span></span></span>`;
  }

  // Lente de agua: un mapa de desplazamiento que curva lo que está debajo de Gota
  // (el centro aumenta, el borde comprime, como una gota real). Solo Chrome lo aplica;
  // en Safari/iPhone Gota queda como vidrio esmerilado.
  const CON_LENTE = /Chrome\//.test(navigator.userAgent) && !/iPhone|iPad|iPod/.test(navigator.userAgent);
  function crearLente() {
    if (document.getElementById("gota-lente")) return;
    const N = 112, cv = document.createElement("canvas");
    cv.width = cv.height = N;
    const cx = cv.getContext("2d"), img = cx.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + .5) / N * 2 - 1, y = (j + .5) / N * 2 - 1, r = Math.hypot(x, y);
      let dx = 0, dy = 0;
      if (r < 1) { const k = 1 - Math.sqrt(1 - r * r), m = .22 - .95 * k * k; dx = -m * x; dy = -m * y; }
      const o = (j * N + i) * 4;
      img.data[o] = Math.max(0, Math.min(255, Math.round(128 + dx * 127.5)));
      img.data[o + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127.5)));
      img.data[o + 2] = 128; img.data[o + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    const defs = document.createElement("div");
    defs.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
      <filter id="gota-lente" x="0" y="0" width="56" height="56" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
        <feImage href="${cv.toDataURL()}" x="0" y="0" width="56" height="56" preserveAspectRatio="none" result="mapa"></feImage>
        <feDisplacementMap in="SourceGraphic" in2="mapa" scale="56" xChannelSelector="R" yChannelSelector="G"></feDisplacementMap>
      </filter></svg>`;
    document.body.appendChild(defs.firstElementChild);
  }

  const FRASE_MOOD = {
    feliz:      "¡Venís bien! Esto es lo que tengo para vos:",
    preocupada: "Ojo, hay cosas que necesitan atención:",
    fiesta:     "¡Meta cumplida! 🎉 Igual te dejo algunos datos:",
    pensando:   "Estoy mirando tus datos…",
  };

  // ---------- Utilidades de fecha y texto ----------
  const hoy0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const aFecha = (f) => { const [y, m, d] = String(f).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const diasDesde = (f) => Math.round((hoy0() - aFecha(f)) / 864e5);
  const primerNombre = (s) => {
    const n = String(s || "").trim().split(/\s+/)[0] || "";
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : "";
  };
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  // Avance del trimestre contra la meta de aprobados
  function ritmo(trim, aprob, meta, maxPosible) {
    if (!trim?.fecha_inicio || !trim?.fecha_fin || !meta) return null;
    const ini = aFecha(trim.fecha_inicio), fin = aFecha(trim.fecha_fin), h = hoy0();
    const largo = Math.max(1, (fin - ini) / 864e5);
    const frac = Math.min(1, Math.max(0, (h - ini) / 864e5 / largo));
    const faltan = Math.max(0, meta - aprob);
    const diasRest = Math.max(0, Math.round((fin - h) / 864e5));
    return {
      frac, faltan, diasRest,
      semanasRest: Math.max(1, Math.ceil(diasRest / 7)),
      pctMeta: Math.round((aprob / meta) * 100),
      pctTiempo: Math.round(frac * 100),
      // Proyección lineal recién cuando pasó un cuarto del trimestre (antes no es representativa)
      proy: frac >= 0.25 ? Math.min(maxPosible ?? Infinity, Math.round(aprob / frac)) : null,
      atrasado: faltan > 0 && (aprob / meta) * 100 < frac * 100 - 10,
      cumplido: faltan === 0,
    };
  }

  // Observaciones de una lista de alumnos, agrupadas y ordenadas por fecha
  async function traerObs(ids) {
    if (!ids.length) return {};
    const { data } = await supa.from("observaciones").select("alumno_id,fecha,creado,porcentaje,items")
      .in("alumno_id", ids).order("fecha").order("creado");
    const m = {};
    (data || []).forEach((o) => { (m[o.alumno_id] = m[o.alumno_id] || []).push(o); });
    return m;
  }

  function infoItem(key) {
    for (const g of RUBRICA) {
      const it = g.items.find((i) => i.key === key);
      if (it) return { cat: g.cat, label: it.label };
    }
    return { cat: "", label: key };
  }

  // Ítems con más "No logrado" en la última observación de los alumnos en seguimiento
  function itemsFlojos(lista, obsMap) {
    const cuenta = {}; let n = 0;
    lista.forEach((a) => {
      const arr = obsMap[a.alumno_id];
      if (!arr?.length) return;
      n++;
      Object.entries(arr[arr.length - 1].items || {}).forEach(([k, v]) => {
        if (Number(v) === 0) cuenta[k] = (cuenta[k] || 0) + 1;
      });
    });
    const minimo = Math.max(2, Math.ceil(n * 0.25));
    const top = Object.entries(cuenta).filter(([, c]) => c >= minimo)
      .sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([key, c]) => ({ key, c, ...infoItem(key) }));
    return { n, top };
  }

  // Sin avance en las últimas observaciones (3 o más, la mejor de las 2 últimas no supera a la anterior por más de 2 pts)
  function estaEstancado(arr) {
    if (!arr || arr.length < 3) return false;
    const [a, b, c] = arr.slice(-3).map((o) => Number(o.porcentaje));
    return Math.max(b, c) <= a + 2;
  }

  // ============================================================
  //  REGLAS · COORDINADOR DE SEDE
  // ============================================================
  async function calcularCoordinador() {
    const p = state.profile;
    const nombre = primerNombre(p.nombre);
    const hola = nombre ? `¡Hola ${nombre}!` : "¡Hola!";
    if (!p.sede_id) {
      return { mood: "pensando", saludo: `${hola} Todavía no tenés una sede asignada. Pedíselo al administrador.`, cards: [] };
    }
    const trim = state.trimestreActivo;
    const nInv = trim ? sedesDeTrimestre(trim.id).length : state.sedes.length;
    const m = metasTrimestre(trim, nInv);

    let q = supa.from("alumno_estado").select("*").eq("activo", true).order("nombre");
    if (trim) q = q.eq("trimestre_id", trim.id);
    const { data: rows0, error } = await q;
    if (error) throw error;
    const rows = (rows0 || []).filter((r) => !esSedePrueba(r.sede_id));
    const ids = rows.map((r) => r.alumno_id);
    const [obsMap, rV, rI] = await Promise.all([
      traerObs(ids),
      ids.length ? supa.from("verificaciones").select("alumno_id,estado").in("alumno_id", ids) : { data: [] },
      ids.length ? supa.from("video_inicial").select("alumno_id,estado").in("alumno_id", ids) : { data: [] },
    ]);
    const vMap = {}; (rV.data || []).forEach((x) => (vMap[x.alumno_id] = x.estado));
    const iMap = {}; (rI.data || []).forEach((x) => (iMap[x.alumno_id] = x.estado));
    const nombreDe = {}; rows.forEach((r) => (nombreDe[r.alumno_id] = r.nombre));

    const cards = [];
    // "alcanzo" = llegó al objetivo por puntaje (aunque le falte el video); en bases viejas no existe y vale aprobado
    const alcanzo = (r) => r.alcanzo ?? r.aprobado;
    const enSeguimiento = rows.filter((r) => !alcanzo(r));
    const aprob = rows.filter((r) => r.aprobado).length;

    // 1) Mensajes del administrador sin leer
    const sinLeer = state.notifs.filter((n) => !n.leida && n.tipo === "mensaje" && n.alumno_id);
    if (sinLeer.length) {
      const porAlumno = [...new Set(sinLeer.map((n) => Number(n.alumno_id)))];
      cards.push({
        clave: "msj|" + sinLeer.map((n) => n.id).sort().join(","),
        prio: 1, icono: "💬", titulo: "Mensajes del administrador sin leer",
        texto: `Tenés ${plural(sinLeer.length, "mensaje nuevo", "mensajes nuevos")} en ${plural(porAlumno.length, "alumno", "alumnos")}.`,
        corto: `tenés ${plural(sinLeer.length, "mensaje nuevo", "mensajes nuevos")} del administrador 💬`,
        alumnos: porAlumno.map((id) => ({ id, nombre: nombreDe[id] || "Ver mensaje", chat: true })),
      });
    }

    // 2) Alumnos sin primera observación
    const sinBase = rows.filter((r) => !r.n_obs);
    if (sinBase.length) {
      cards.push({
        prio: 1, icono: "📝", titulo: "Alumnos sin primera observación",
        texto: `${plural(sinBase.length, "alumno todavía no tiene", "alumnos todavía no tienen")} la 1ª observación. Sin la línea de base no se puede calcular su objetivo.`,
        corto: `${plural(sinBase.length, "alumno espera", "alumnos esperan")} su primera observación 📝`,
        alumnos: sinBase.map((r) => ({ id: r.alumno_id, nombre: r.nombre })),
      });
    }

    // 3) Volver a observar (hace mucho que no se observan)
    const atrasados = enSeguimiento.filter((r) => r.n_obs > 0 && r.ultima_fecha && diasDesde(r.ultima_fecha) >= DIAS_SIN_OBSERVAR)
      .map((r) => ({ ...r, dias: diasDesde(r.ultima_fecha) })).sort((a, b) => b.dias - a.dias);
    if (atrasados.length) {
      cards.push({
        prio: 1, icono: "👀", titulo: "Para volver a observar",
        texto: `${plural(atrasados.length, "alumno lleva", "alumnos llevan")} ${DIAS_SIN_OBSERVAR} días o más sin observar. El más atrasado: <b>${esc(atrasados[0].nombre)}</b>, hace ${atrasados[0].dias} días.`,
        corto: `tenés ${plural(atrasados.length, "alumno", "alumnos")} sin observar hace más de ${DIAS_SIN_OBSERVAR} días 👀`,
        alumnos: atrasados.map((r) => ({ id: r.alumno_id, nombre: r.nombre, extra: `${r.dias} d` })),
      });
    }

    // 4) Videos pendientes
    const faltanCierre = rows.filter((r) => alcanzo(r) && (!vMap[r.alumno_id] || vMap[r.alumno_id] === "rechazado"));
    if (faltanCierre.length) {
      const noCuentan = faltanCierre.filter((r) => r.pendiente_video).length;
      cards.push({
        prio: 1, icono: "📹", titulo: "Videos de cierre por subir",
        texto: `${plural(faltanCierre.length, "alumno alcanzó", "alumnos alcanzaron")} el objetivo y ${faltanCierre.length === 1 ? "necesita" : "necesitan"} sus 2 videos (o volver a subirlos si fueron rechazados).
          ${noCuentan ? `<br><b>${plural(noCuentan, "no cuenta", "no cuentan")} como aprobado hasta que subas los videos.</b>` : ""}`,
        corto: `hay ${plural(faltanCierre.length, "alumno que alcanzó", "alumnos que alcanzaron")} el objetivo esperando sus videos de cierre 📹`,
        alumnos: faltanCierre.map((r) => ({ id: r.alumno_id, nombre: r.nombre, extra: vMap[r.alumno_id] === "rechazado" ? "rechazado" : "" })),
      });
    }
    const faltanInicial = rows.filter((r) => r.n_obs > 0 && (!iMap[r.alumno_id] || iMap[r.alumno_id] === "rechazado"));
    if (faltanInicial.length) {
      const sinBaseValida = faltanInicial.filter((r) => r.pendiente_video).length;
      cards.push({
        prio: sinBaseValida ? 1 : 2, icono: "🎬", titulo: "Video inicial por subir",
        texto: `${plural(faltanInicial.length, "alumno no tiene", "alumnos no tienen")} el video inicial cargado (o fue rechazado).
          ${sinBaseValida ? `<br><b>Su línea de base no cuenta hasta que subas el video.</b>` : ""}`,
        corto: sinBaseValida ? `${plural(sinBaseValida, "alumno espera", "alumnos esperan")} su video inicial 🎬` : null,
        alumnos: faltanInicial.map((r) => ({ id: r.alumno_id, nombre: r.nombre, extra: iMap[r.alumno_id] === "rechazado" ? "rechazado" : "" })),
      });
    }

    // 5) Ritmo del trimestre
    const r = ritmo(trim, aprob, m.sedeAprob, rows.length);
    if (!trim) {
      cards.push({ prio: 3, icono: "📅", titulo: "Sin trimestre activo", texto: "Cuando el administrador active el trimestre, voy a poder medir tu ritmo contra la meta." });
    } else if (r?.cumplido) {
      cards.push({ prio: 3, icono: "🏆", titulo: "¡Meta del trimestre cumplida!", texto: `Llevás <b>${aprob}</b> aprobados y la meta era ${m.sedeAprob}. ¡Excelente trabajo! Cada aprobado de más suma para el objetivo del grupo.` });
    } else if (r) {
      const proy = r.proy != null ? ` A este ritmo cerrarías con unos <b>${r.proy}</b>.` : "";
      const porSemana = Math.ceil(r.faltan / r.semanasRest);
      cards.push({
        clave: `ritmo|${aprob}|${m.sedeAprob}`,
        prio: r.atrasado ? 1 : 3, icono: r.atrasado ? "⏱️" : "📈",
        titulo: r.atrasado ? "Ritmo por debajo de la meta" : "Ritmo del trimestre",
        texto: `Pasó el <b>${r.pctTiempo}%</b> del trimestre y llevás <b>${aprob} de ${m.sedeAprob}</b> aprobados (${r.pctMeta}% de la meta).${proy}
          Te ${r.faltan === 1 ? "falta 1 aprobado" : `faltan ${r.faltan} aprobados`} en ${plural(r.diasRest, "día", "días")}${r.faltan ? `: más o menos <b>${plural(porSemana, "por semana", "por semana")}</b>` : ""}.`,
        corto: r.atrasado ? `tu ritmo viene por debajo de la meta: ${aprob} de ${m.sedeAprob} aprobados ⏱️` : null,
      });
    }

    // 6) Oportunidades: cerca del objetivo
    const cerca = enSeguimiento.filter((x) => x.n_obs > 0 && x.objetivo != null && x.mejor_pct != null)
      .map((x) => ({ ...x, gap: Math.round((Number(x.objetivo) - Number(x.mejor_pct)) * 10) / 10 }))
      .filter((x) => x.gap > 0 && x.gap <= PTS_CERCA).sort((a, b) => a.gap - b.gap);
    if (cerca.length) {
      cards.push({
        prio: 2, icono: "🎯", titulo: "Cerca del objetivo",
        texto: `${plural(cerca.length, "alumno está", "alumnos están")} a ${PTS_CERCA} puntos o menos de aprobar. Con una buena observación más pueden lograrlo: priorizalos.`,
        alumnos: cerca.map((x) => ({ id: x.alumno_id, nombre: x.nombre, extra: `a ${x.gap} pts` })),
      });
    }

    // 7) Estancados
    const estancados = enSeguimiento.filter((x) => estaEstancado(obsMap[x.alumno_id]));
    if (estancados.length) {
      cards.push({
        prio: 2, icono: "🧱", titulo: "Alumnos estancados",
        texto: `${plural(estancados.length, "alumno no mejoró", "alumnos no mejoraron")} en sus últimas observaciones. Probá enfocar la clase en 1 o 2 ítems puntuales en lugar de todo a la vez.`,
        alumnos: estancados.map((x) => ({ id: x.alumno_id, nombre: x.nombre })),
      });
    }

    // 8) Ítems flojos del grupo + consejo
    const flojos = itemsFlojos(enSeguimiento, obsMap);
    if (flojos.top.length) {
      cards.push({
        prio: 2, icono: "🏊", titulo: "Lo que más le cuesta a tu grupo",
        texto: flojos.top.map((f) => `<div class="gota-item"><b>${esc(f.cat)} · ${esc(f.label)}</b>: ${f.c} de ${flojos.n} alumnos en NL.
          ${CONSEJOS[f.cat] ? `<div class="small">💡 ${esc(CONSEJOS[f.cat])}</div>` : ""}</div>`).join(""),
      });
    }

    // 9) Avance de carga (niños / adultos)
    const metaSeg = Math.round(m.sedeAlumnos / 2);
    const nAd = rows.filter((x) => segmentoAlumno(x.actividad) === "adulto").length;
    const nNi = rows.filter((x) => segmentoAlumno(x.actividad) === "nino").length;
    const sinAct = rows.filter((x) => !segmentoAlumno(x.actividad));
    const fAd = Math.max(0, metaSeg - nAd), fNi = Math.max(0, metaSeg - nNi);
    const faltaCarga = Math.max(0, m.sedeAlumnos - rows.length);
    if (faltaCarga || fAd || fNi || sinAct.length) {
      const partes = [];
      if (fAd) partes.push(plural(fAd, "adulto", "adultos"));
      if (fNi) partes.push(plural(fNi, "niño", "niños"));
      cards.push({
        prio: 2, icono: "📋", titulo: "Avance de carga",
        texto: `Llevás <b>${rows.length} de ${m.sedeAlumnos}</b> alumnos (${nAd}/${metaSeg} adultos · ${nNi}/${metaSeg} niños).
          ${partes.length ? `Te faltan ${partes.join(" y ")}.` : ""}
          ${sinAct.length ? `<br>${plural(sinAct.length, "alumno no tiene", "alumnos no tienen")} la actividad cargada: completala para que cuente como niño o adulto.` : ""}`,
        alumnos: sinAct.map((x) => ({ id: x.alumno_id, nombre: x.nombre, extra: "sin actividad" })),
      });
    } else {
      cards.push({ prio: 3, icono: "✅", titulo: "Carga completa", texto: `Tenés tus ${rows.length} alumnos cargados: ${nAd} adultos y ${nNi} niños.` });
    }

    // 10) Consejo del día (estrategia según la situación)
    const consejos = [];
    if (sinBase.length) consejos.push("Hacé cuanto antes las primeras observaciones pendientes: sin línea de base el alumno no puede avanzar hacia su objetivo.");
    if (cerca.length) consejos.push(`Empezá la semana por los que están cerca del objetivo (${esc(cerca[0].nombre)} es el más próximo): son los aprobados más rápidos.`);
    if (atrasados.length) consejos.push(`Armá una agenda: para observar a cada alumno cada ${DIAS_SIN_OBSERVAR} días, necesitás unas ${Math.ceil(enSeguimiento.length / 2)} observaciones por semana.`);
    if (estancados.length) consejos.push("A los estancados conviene darles un objetivo chico y concreto por clase, y volver a observarlos cuando lo logren.");
    if (!consejos.length) consejos.push("Mantené el ritmo de observación: registrar seguido muestra el progreso real y anticipa a quién reforzar.");
    cards.push({ prio: 3, icono: "💡", titulo: "Mi consejo de hoy", texto: consejos.slice(0, 2).join("<br>") });

    return armarResultado(hola, cards, r);
  }

  // ============================================================
  //  REGLAS · ADMINISTRADOR (vista general)
  // ============================================================
  async function calcularAdmin() {
    const nombre = primerNombre(state.profile.nombre);
    const hola = nombre ? `¡Hola ${nombre}!` : "¡Hola!";
    const trim = state.trimestreActivo || state.trimestreSel;
    const involved = trim ? sedesDeTrimestre(trim.id) : state.sedes.map((s) => s.id);
    const sedesInv = state.sedes.filter((s) => involved.includes(s.id) && !s.es_prueba);
    const m = metasTrimestre(trim, sedesInv.length);

    let q = supa.from("alumno_estado").select("*").eq("activo", true);
    if (trim) q = q.eq("trimestre_id", trim.id);
    const [{ data: rows0, error }, { data: profs }, { data: vc }, { data: vin }] = await Promise.all([
      q,
      supa.from("profiles").select("id,nombre,sede_id,rol").eq("rol", "coordinador"),
      supa.from("verificaciones").select("alumno_id,estado").eq("estado", "pendiente"),
      supa.from("video_inicial").select("alumno_id,estado").eq("estado", "pendiente"),
    ]);
    if (error) throw error;
    const rows = (rows0 || []).filter((r) => !esSedePrueba(r.sede_id));
    const nombreDe = {}; rows.forEach((r) => (nombreDe[r.alumno_id] = r.nombre));
    const alcanzo = (r) => r.alcanzo ?? r.aprobado;
    const obsMap = await traerObs(rows.filter((r) => !alcanzo(r)).map((r) => r.alumno_id));

    const cards = [];
    const aprob = rows.filter((r) => r.aprobado).length;

    // 1) Mensajes de coordinadores sin leer
    const sinLeer = state.notifs.filter((n) => !n.leida && n.tipo === "mensaje");
    if (sinLeer.length) {
      const vistos = new Set(); const destinos = [];
      sinLeer.forEach((n) => {
        const k = n.alumno_id ? "a" + n.alumno_id : "p" + n.pre_alumno_id;
        if (vistos.has(k)) return; vistos.add(k);
        destinos.push(n.alumno_id
          ? { id: Number(n.alumno_id), nombre: nombreDe[n.alumno_id] || "Ver mensaje", chat: true }
          : { pre: Number(n.pre_alumno_id), nombre: "Pre-equipo", chat: true });
      });
      cards.push({
        clave: "msj|" + sinLeer.map((n) => n.id).sort().join(","),
        prio: 1, icono: "💬", titulo: "Mensajes de coordinadores sin leer",
        texto: `Tenés ${plural(sinLeer.length, "mensaje nuevo", "mensajes nuevos")} esperando respuesta.`,
        corto: `tenés ${plural(sinLeer.length, "mensaje", "mensajes")} de coordinadores sin leer 💬`,
        alumnos: destinos,
      });
    }

    // 2) Videos por verificar
    const pend = (vc || []).length + (vin || []).length;
    if (pend) {
      cards.push({
        clave: "pend|" + [...(vc || []).map((x) => "c" + x.alumno_id), ...(vin || []).map((x) => "i" + x.alumno_id)].sort().join(","),
        prio: 1, icono: "📹", titulo: "Videos por verificar",
        texto: `Hay ${plural(pend, "video", "videos")} esperando tu revisión (${(vc || []).length} de cierre · ${(vin || []).length} iniciales).`,
        corto: `hay ${plural(pend, "video", "videos")} esperando tu verificación 📹`,
        accion: { label: "Ir a Verificaciones", route: "verificaciones" },
      });
    }

    // 3) Cómo viene cada sede
    const porSede = sedesInv.map((s) => {
      const rs = rows.filter((r) => r.sede_id === s.id);
      const ap = rs.filter((r) => r.aprobado).length;
      const sinObs = rs.filter((r) => !alcanzo(r) && (!r.n_obs || (r.ultima_fecha && diasDesde(r.ultima_fecha) >= DIAS_SIN_OBSERVAR))).length;
      const rt = ritmo(trim, ap, m.sedeAprob, rs.length);
      return { sede: s, coord: (profs || []).find((p) => p.sede_id === s.id), n: rs.length, ap, sinObs, rt };
    });
    const atrasadas = porSede.filter((p) => p.rt?.atrasado);
    if (atrasadas.length) {
      cards.push({
        clave: "sedes|" + atrasadas.map((p) => `${p.sede.id}:${p.ap}`).join(","),
        prio: 1, icono: "⏱️", titulo: "Sedes con ritmo por debajo de la meta",
        texto: atrasadas.map((p) => `<b>${esc(p.sede.nombre)}</b>${p.coord?.nombre ? ` (${esc(p.coord.nombre)})` : ""}: ${p.ap}/${m.sedeAprob} aprobados con el ${p.rt.pctTiempo}% del trimestre transcurrido.`).join("<br>"),
        corto: `${plural(atrasadas.length, "sede viene", "sedes vienen")} por debajo de la meta ⏱️`,
      });
    }
    if (porSede.length) {
      cards.push({
        prio: 2, icono: "🏫", titulo: "Cómo viene cada sede",
        texto: `<div class="tabla-scroll"><table class="tbl gota-tbl"><thead><tr><th>Sede</th><th>Cargados</th><th>Aprob.</th><th>Sin obs.</th><th></th></tr></thead><tbody>
          ${porSede.map((p) => `<tr><td><b>${esc(p.sede.nombre)}</b>${p.coord?.nombre ? `<div class="small muted">${esc(p.coord.nombre)}</div>` : ""}</td>
            <td>${p.n}/${m.sedeAlumnos}</td><td>${p.ap}/${m.sedeAprob}</td>
            <td>${p.sinObs ? `<b style="color:var(--rojo)">${p.sinObs}</b>` : "0"}</td>
            <td>${p.rt?.cumplido ? "🏆" : p.rt?.atrasado ? "⚠️" : "✅"}</td></tr>`).join("")}
          </tbody></table></div>
          <div class="small muted">"Sin obs." = sin 1ª observación o ${DIAS_SIN_OBSERVAR}+ días sin observar.</div>`,
        accion: { label: "Ver Tablero", route: "tablero" },
      });
    }

    // 4) Ritmo general del grupo
    const r = ritmo(trim, aprob, m.grupoAprob, rows.length);
    if (r) {
      cards.push({
        clave: `ritmo|${aprob}|${m.grupoAprob}`,
        prio: r.atrasado ? 1 : 3, icono: r.cumplido ? "🏆" : "📈", titulo: "Ritmo general del grupo",
        texto: `Pasó el <b>${r.pctTiempo}%</b> del trimestre y el grupo lleva <b>${aprob} de ${m.grupoAprob}</b> aprobados (${r.pctMeta}% de la meta).
          ${r.proy != null && !r.cumplido ? ` A este ritmo cerraría con unos <b>${r.proy}</b>.` : ""}`,
        corto: r.atrasado ? `el grupo viene por debajo de la meta: ${aprob} de ${m.grupoAprob} aprobados ⏱️` : null,
      });
    }

    // 5) Ítems flojos del grupo general
    const flojos = itemsFlojos(rows.filter((x) => !alcanzo(x)), obsMap);
    if (flojos.top.length) {
      cards.push({
        prio: 3, icono: "🏊", titulo: "Lo que más cuesta en todas las sedes",
        texto: flojos.top.map((f) => `<div class="gota-item"><b>${esc(f.cat)} · ${esc(f.label)}</b>: ${f.c} de ${flojos.n} alumnos en NL.</div>`).join("")
          + `<div class="small muted">Un buen tema para compartir con los coordinadores.</div>`,
      });
    }

    return armarResultado(hola, cards, r);
  }

  function armarResultado(hola, cards, r) {
    cards.sort((a, b) => a.prio - b.prio);
    const urgentes = cards.filter((c) => c.prio === 1);
    const mood = r?.cumplido ? "fiesta" : (urgentes.length >= 2 || r?.atrasado) ? "preocupada" : "feliz";
    const top = urgentes.find((c) => c.corto);
    const saludo = top
      ? `${hola} Hoy ${top.corto}${urgentes.length > 1 ? `<br><span class="small muted">Y ${plural(urgentes.length - 1, "cosa más", "cosas más")} para revisar. Tocame 👇</span>` : ""}`
      : r?.cumplido ? `${hola} ¡La meta está cumplida! 🎉 Tocame para ver el detalle.`
      : `${hola} Vas muy bien, hoy no hay urgencias 💪 Tocame si querés ver cómo venís.`;
    return { mood, saludo, cards, urgentes: urgentes.length };
  }

  // Antes de cada cálculo trae de la base qué avisos ya marcaste como leídos (sincroniza los dispositivos)
  const calcular = async () => {
    await cargarVistos();
    return state.profile?.rol === "admin" ? calcularAdmin() : calcularCoordinador();
  };

  // ---------- Avisos ya vistos ("Marcar como leído"), sincronizados entre dispositivos ----------
  // Cada aviso urgente tiene una "huella" (qué alumnos, qué mensajes, cuántos aprobados…).
  // Al marcar como leído se guardan las huellas en la base (tabla gota_vistos, una fila por usuario);
  // si un aviso cambia, vuelve a contar como nuevo. En el dispositivo queda una copia por si no hay conexión.
  const claveCard = (c) => c.clave || `${c.titulo}|${(c.alumnos || []).map((a) => a.id ?? "p" + a.pre).sort().join(",")}`;
  const vistosKey = () => "gota-vistos-" + (state.profile?.id || "");
  let vistos = null;   // Set con las huellas vistas (null = todavía no se cargó)
  const leerVistosLocal = () => {
    try { return new Set(JSON.parse(localStorage.getItem(vistosKey())) || []); } catch (_) { return new Set(); }
  };
  const guardarVistosLocal = () => {
    try { localStorage.setItem(vistosKey(), JSON.stringify([...vistos])); } catch (_) {}
  };
  const leerVistos = () => vistos || leerVistosLocal();
  async function cargarVistos() {
    if (!state.profile) return;
    try {
      const { data, error } = await supa.from("gota_vistos").select("claves").eq("usuario_id", state.profile.id).maybeSingle();
      if (error) throw error;
      if (data && Array.isArray(data.claves)) { vistos = new Set(data.claves); guardarVistosLocal(); }
      else {   // primera vez en la base: subimos lo que ya estaba marcado en este dispositivo
        vistos = leerVistosLocal();
        if (vistos.size) subirVistos();
      }
    } catch (e) {
      vistos = leerVistosLocal();   // sin conexión (o sin la migración 22): usamos la copia del dispositivo
    }
  }
  function subirVistos() {
    supa.from("gota_vistos")
      .upsert({ usuario_id: state.profile.id, claves: [...vistos], actualizado: new Date().toISOString() })
      .then(({ error }) => { if (error) console.warn("Gota: no se pudo sincronizar lo leído:", error.message); });
  }
  const nuevosDe = (res) => {
    const v = leerVistos();
    return (res?.cards || []).filter((c) => c.prio === 1 && !v.has(claveCard(c)));
  };
  function marcarLeido() {
    vistos = new Set((ultimo?.cards || []).filter((c) => c.prio === 1).map(claveCard));
    guardarVistosLocal();
    subirVistos();
  }

  // ============================================================
  //  INTERFAZ · la esfera de agua, la burbuja de saludo y el panel
  // ============================================================
  const R = 28, MARGEN = 12, ESPERA_MS = 380, IMAN = 72, DORMIR_MS = 45000;
  const reducido = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let montado = false, ultimo = null, saludoHecho = false;
  let timerBurbuja = null, timerRefresco = null, timerVida = null, timerParpadeo = null, raf = 0;
  let capa, gota, cuerpo, ojosEl, sombra, ondas, bur, satGota, satCuello, satHueco, satBrillo, satNum;

  // Estado físico: posición, velocidad, deformación tipo mercurio y mirada
  const st = {
    x: 0, y: 0, vx: 0, vy: 0, px: 0, py: 0, tx: null, ty: null, arrastre: false,
    eje: 0, s: 0, sv: 0, lift: 0, liftT: 0, p: 0, pv: 0,
    mirX: 0, mirY: 0, mirTX: 0, mirTY: 0, ultimoMirar: -1e9, proxVistazo: 0, finVistazo: 0, vistazo: [0, 0],
  };
  const W = () => innerWidth, H = () => innerHeight;
  const clampX = (v) => Math.min(W() - R - MARGEN, Math.max(R + MARGEN, v));
  const clampY = (v) => Math.min(H() - R - MARGEN, Math.max(R + MARGEN, v));
  const casa = () => ({ x: W() - R - 18, y: H() - R - 18 });   // lugar original: abajo a la derecha

  function montar() {
    if (montado) return;
    montado = true;
    crearLente();
    capa = document.createElement("div");
    capa.id = "gota-capa"; capa.className = "no-print";
    capa.innerHTML = `
      <div id="gota-ondas"></div>
      <div class="gota-sombra" id="gota-sombra"></div>
      <svg class="gota-sat" aria-hidden="true">
        <defs><mask id="gota-sat-mascara" maskUnits="userSpaceOnUse" x="-4000" y="-4000" width="12000" height="12000">
          <rect x="-4000" y="-4000" width="12000" height="12000" fill="#fff"></rect>
          <circle id="gota-sat-hueco" r="27.6" fill="#000"></circle></mask></defs>
        <path id="gota-sat-cuello" mask="url(#gota-sat-mascara)"></path>
        <circle class="sat-gota" id="gota-sat-gota" r="0"></circle>
        <ellipse id="gota-sat-brillo" fill="#fff" opacity=".42" rx="0" ry="0"></ellipse>
        <text id="gota-sat-num" text-anchor="middle" dominant-baseline="central" fill="#fff" font-size="10.5" font-weight="700"></text>
      </svg>
      <div class="gota e-tranquila" id="gota" role="button" tabindex="0"
           aria-label="Gota, tu asistente. Tocá para ver sus avisos; mantené presionado para moverla.">
        <div class="gota-cuerpo" id="gota-cuerpo">
          <div class="piel" id="gota-piel"></div>
          <div class="ojos" id="gota-ojos"><span class="ojo izq"></span><span class="ojo der"></span></div>
        </div>
      </div>
      <div class="gota-burbuja" id="gota-burbuja" role="status">
        <button class="gota-x" id="gota-x" aria-label="Cerrar">×</button>
        <div id="gota-burbuja-txt"></div>
      </div>`;
    document.body.appendChild(capa);
    gota = $("#gota"); cuerpo = $("#gota-cuerpo"); ojosEl = $("#gota-ojos"); sombra = $("#gota-sombra");
    ondas = $("#gota-ondas"); bur = $("#gota-burbuja");
    satGota = $("#gota-sat-gota"); satCuello = $("#gota-sat-cuello"); satHueco = $("#gota-sat-hueco");
    satBrillo = $("#gota-sat-brillo"); satNum = $("#gota-sat-num");
    if (CON_LENTE) {
      const f = "url(#gota-lente) blur(.5px) saturate(1.7) brightness(1.06)", piel = $("#gota-piel");
      piel.style.backdropFilter = f; piel.style.webkitBackdropFilter = f;
    }
    habilitarToques();
    bur.addEventListener("click", abrirPanel);
    $("#gota-x").addEventListener("click", (e) => { e.stopPropagation(); ocultarBurbuja(); });
    document.addEventListener("pointermove", alPuntero, { passive: true });
    document.addEventListener("pointerdown", alPuntero, { passive: true });
    document.addEventListener("keydown", actividad);
    aplicarPos();
    ultimaActividad = performance.now();
    programarParpadeo();
    clearInterval(timerRefresco); timerRefresco = setInterval(() => refrescar(), REFRESCO_MS);
    clearInterval(timerVida); timerVida = setInterval(vida, 1000);
    tPrev = performance.now();
    raf = requestAnimationFrame(frame);
  }

  // ---------- Posición guardada en este dispositivo (proporción de la pantalla) ----------
  const POS_KEY = "gota-pos";
  const leerPos = () => { try { return JSON.parse(localStorage.getItem(POS_KEY)); } catch (_) { return null; } };
  const guardarPos = (p) => {
    try { p ? localStorage.setItem(POS_KEY, JSON.stringify(p)) : localStorage.removeItem(POS_KEY); } catch (_) {}
  };
  function aplicarPos() {
    const p = leerPos(), c = casa();
    st.x = clampX(p ? p.x * W() : c.x); st.y = clampY(p ? p.y * H() : c.y);
    st.tx = st.ty = null; st.vx = st.vy = 0;
  }
  window.addEventListener("resize", () => { if (montado) aplicarPos(); });

  // ---------- Tocar (abre el panel) y mantener presionado (arrastrar) ----------
  let pulsando = null, timerLargo = null;
  function habilitarToques() {
    gota.addEventListener("contextmenu", (e) => e.preventDefault());   // sin menú del toque largo
    gota.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      pulsando = { x: e.clientX, y: e.clientY, offX: e.clientX - st.x, offY: e.clientY - st.y };
      try { gota.setPointerCapture(e.pointerId); } catch (_) {}
      clearTimeout(timerLargo);
      timerLargo = setTimeout(() => {
        if (!pulsando) return;
        st.arrastre = true; st.tx = st.ty = null; st.liftT = 1; st.px = st.x; st.py = st.y;
        gota.classList.add("arrastrando"); ocultarBurbuja();
        try { navigator.vibrate?.(12); } catch (_) {}
      }, ESPERA_MS);
    });
    gota.addEventListener("pointermove", (e) => {
      if (!pulsando) return;
      if (!st.arrastre) {
        // Si el dedo se corrió antes del toque largo, no era para moverla
        if (Math.hypot(e.clientX - pulsando.x, e.clientY - pulsando.y) > 10) { clearTimeout(timerLargo); pulsando = null; }
        return;
      }
      st.px = clampX(e.clientX - pulsando.offX); st.py = clampY(e.clientY - pulsando.offY);
    });
    const soltar = (e) => {
      clearTimeout(timerLargo);
      if (st.arrastre) {
        st.arrastre = false; st.liftT = 0; gota.classList.remove("arrastrando");
        st.pv = reducido ? 0 : 1.8;   // se aplasta un instante al apoyarse
        onda(st.x, st.y, 1);
        imanar();
        guardarPos({ x: st.tx / W(), y: st.ty / H() });
      } else if (pulsando && e.type === "pointerup") {
        tocar();
      }
      pulsando = null;
    };
    gota.addEventListener("pointerup", soltar);
    gota.addEventListener("pointercancel", soltar);
    gota.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tocar(); }
    });
  }
  function tocar() {
    st.eje = Math.random() * Math.PI; st.sv = reducido ? 0 : 2;
    onda(st.x, st.y, .45);
    abrirPanel();
  }
  // Bordes magnéticos: cerca de un costado (o lanzada rápido) se pega al borde
  function imanar() {
    let tx = clampX(st.x);
    if (Math.abs(st.vx) > 900) tx = st.vx > 0 ? W() - R - MARGEN : R + MARGEN;
    else if (st.x - R < IMAN) tx = R + MARGEN;
    else if (W() - (st.x + R) < IMAN) tx = W() - R - MARGEN;
    st.tx = tx; st.ty = clampY(st.y);
  }

  // ---------- Expresión ----------
  const ESTADOS = ["tranquila", "feliz", "preocupada", "pensando", "dormida"];
  let estado = "tranquila", expresionBase = "tranquila", ultimaActividad = 0, campanaAntes = null, tic = 0;
  function setEstado(e) {
    if (!gota || e === estado) return;
    estado = e;
    gota.classList.add("parpadeo");
    setTimeout(() => {
      if (!gota) return;
      ESTADOS.forEach((x) => gota.classList.remove("e-" + x));
      gota.classList.add("e-" + estado);
      gota.classList.remove("parpadeo");
      if (estado === "feliz") { bote(); onda(st.x, st.y, .6); }
    }, 130);
  }
  function ponerAnimo(mood) {
    expresionBase = EXPRESION[mood] || "tranquila";
    if (estado !== "dormida") setEstado(expresionBase);
  }
  function parpadear(doble) {
    if (!gota || estado === "dormida" || gota.classList.contains("sorpresa")) return;
    gota.classList.add("parpadeo");
    setTimeout(() => {
      gota?.classList.remove("parpadeo");
      if (doble) setTimeout(() => parpadear(false), 150);
    }, 120);
  }
  function programarParpadeo() {
    clearTimeout(timerParpadeo);
    timerParpadeo = setTimeout(() => { parpadear(Math.random() < .22); programarParpadeo(); }, 2400 + Math.random() * 3800);
  }
  function bote() { st.eje = -Math.PI / 2; st.sv = reducido ? 0 : 2.6; }
  function actividad() {
    ultimaActividad = performance.now();
    if (estado === "dormida") despertar();
  }
  function despertar() {
    gota?.classList.add("sorpresa");
    setTimeout(() => { gota?.classList.remove("sorpresa"); setEstado(expresionBase); }, 420);
  }
  // Pulso de vida, una vez por segundo: se duerme si no la usás, festeja, se preocupa,
  // y mira hacia la campanita cuando llega una notificación nueva
  function vida() {
    if (!gota || st.arrastre) return;
    tic++;
    if (estado !== "dormida" && !$("#modal-root .modal") && performance.now() - ultimaActividad > DORMIR_MS) setEstado("dormida");
    if (estado === "feliz" && tic % 3 === 0) bote();
    if (estado === "preocupada" && tic % 6 === 0 && !reducido) { st.eje = 0; st.sv = 1.1; }
    const nb = (state.notifs || []).filter((n) => !n.leida).length;
    if (campanaAntes != null && nb > campanaAntes && estado !== "dormida") mirarCampana();
    campanaAntes = nb;
  }

  // ---------- Mirada: sigue el dedo (o el mouse) ----------
  function mirarHacia(cx, cy, fuerte) {
    const dx = cx - st.x, dy = cy - st.y, d = Math.hypot(dx, dy) || 1, m = Math.min(3.6, d / (fuerte ? 12 : 28));
    st.mirTX = dx / d * m; st.mirTY = dy / d * m * .85; st.ultimoMirar = performance.now();
  }
  function mirarCampana() {
    const b = document.getElementById("btn-notif");
    if (!b) return;
    const r = b.getBoundingClientRect();
    mirarHacia(r.left + r.width / 2, r.top + r.height / 2, true);
  }
  function alPuntero(e) {
    if (!montado || st.arrastre) return;
    if (e.type === "pointerdown") actividad();
    if (estado !== "dormida") mirarHacia(e.clientX, e.clientY);
  }

  // ---------- Ondas en el agua ----------
  function onda(x, y, f = 1) {
    if (reducido || !ondas) return;
    for (let i = 0; i < 2; i++) {
      const o = document.createElement("div");
      o.className = "gota-onda";
      o.style.left = x + "px"; o.style.top = y + "px";
      o.style.setProperty("--f", f);
      o.style.animationDelay = i * 130 + "ms";
      ondas.appendChild(o);
      o.addEventListener("animationend", () => o.remove());
    }
  }

  // ---------- Gotita satélite: los avisos urgentes que todavía no marcaste como leídos ----------
  const sat = { n: 0, vis: false, x: 0, y: 0, vx: 0, vy: 0, r: 0, tween: null, pulso: 0 };
  const radioSat = () => (sat.n > 9 ? 10.5 : 9);
  // Sale por arriba, del lado con más espacio (o por abajo si Gota está pegada arriba)
  const anguloSat = () => { const a = st.x > W() / 2 ? -2.25 : -.9; return st.y < 90 ? -a : a; };
  function emerger() { sat.vis = true; sat.tween = { tipo: "sale", t0: performance.now(), dur: 560 }; }
  function fundir() {
    if (!sat.vis || (sat.tween && sat.tween.tipo === "entra")) return;
    sat.tween = { tipo: "entra", t0: performance.now(), dur: 480, d0: Math.hypot(sat.x - st.x, sat.y - st.y) };
  }
  function actualizarSatelite(n) {
    if (n > 0) {
      const antes = sat.n;
      sat.n = n;
      if (!sat.vis || (sat.tween && sat.tween.tipo === "entra")) emerger();
      else if (n !== antes) { sat.pulso = performance.now(); st.eje = anguloSat(); st.sv = reducido ? 0 : 1.2; }
    } else fundir();
  }
  // Puente líquido entre dos círculos (técnica de "metaballs")
  function puente(r1, r2, c1, c2, v = .5, handle = 2.4) {
    const d = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]);
    if (!r1 || !r2 || d > r1 + r2 * 2.5 || d <= Math.abs(r1 - r2)) return "";
    let u1 = 0, u2 = 0;
    if (d < r1 + r2) {
      u1 = Math.acos((r1 * r1 + d * d - r2 * r2) / (2 * r1 * d));
      u2 = Math.acos((r2 * r2 + d * d - r1 * r1) / (2 * r2 * d));
    }
    const ac = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]), maxS = Math.acos((r1 - r2) / d);
    const a1 = ac + u1 + (maxS - u1) * v, a2 = ac - u1 - (maxS - u1) * v;
    const a3 = ac + Math.PI - u2 - (Math.PI - u2 - maxS) * v, a4 = ac - Math.PI + u2 + (Math.PI - u2 - maxS) * v;
    const p = (c, a, r) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
    const p1 = p(c1, a1, r1), p2 = p(c1, a2, r1), p3 = p(c2, a3, r2), p4 = p(c2, a4, r2);
    const d2 = Math.min(v * handle, Math.hypot(p1[0] - p3[0], p1[1] - p3[1]) / (r1 + r2)) * Math.min(1, d * 2 / (r1 + r2));
    const h1 = p(p1, a1 - Math.PI / 2, r1 * d2), h2 = p(p2, a2 + Math.PI / 2, r1 * d2);
    const h3 = p(p3, a3 + Math.PI / 2, r2 * d2), h4 = p(p4, a4 - Math.PI / 2, r2 * d2);
    const f = (q) => q[0].toFixed(2) + " " + q[1].toFixed(2);
    return `M${f(p1)} C${f(h1)} ${f(h3)} ${f(p3)} L${f(p4)} C${f(h4)} ${f(h2)} ${f(p2)} Z`;
  }
  const easeOutBack = (k) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
  function pasoSatelite(t, dt) {
    if (!sat.vis) {
      satGota.setAttribute("r", 0); satCuello.setAttribute("d", ""); satNum.textContent = ""; satBrillo.setAttribute("rx", 0);
      return;
    }
    const a = anguloSat(), r2 = radioSat(), dReposo = R + r2 + 1.5;
    if (sat.tween) {
      const k = Math.min(1, (t - sat.tween.t0) / sat.tween.dur);
      let d, r;
      if (sat.tween.tipo === "sale") { const e = easeOutBack(k); d = dReposo * e; r = 3 + (r2 - 3) * Math.min(1, e); }
      else { const e = k * k * k; d = sat.tween.d0 * (1 - e); r = r2 * (1 - .8 * e); }
      sat.x = st.x + Math.cos(a) * d; sat.y = st.y + Math.sin(a) * d; sat.vx = sat.vy = 0; sat.r = r;
      if (k >= 1) {
        if (sat.tween.tipo === "entra") {   // se fundió dentro de Gota
          sat.vis = false; sat.n = 0;
          st.eje = a; st.sv = reducido ? 0 : 1.6; onda(st.x, st.y, .5);
        }
        sat.tween = null;
      }
    } else {
      // Sigue a Gota con un poquito de retraso: el puente se estira cuando la movés
      const tx = st.x + Math.cos(a) * dReposo, ty = st.y + Math.sin(a) * dReposo;
      const k = 150, c = reducido ? 2 * Math.sqrt(150) : 13;
      sat.vx += (k * (tx - sat.x) - c * sat.vx) * dt; sat.vy += (k * (ty - sat.y) - c * sat.vy) * dt;
      sat.x += sat.vx * dt; sat.y += sat.vy * dt;
      const dx = sat.x - st.x, dy = sat.y - st.y, dd = Math.hypot(dx, dy), max = R + r2 * 2.2;
      if (dd > max) { sat.x = st.x + dx / dd * max; sat.y = st.y + dy / dd * max; }
      let r = r2;
      if (sat.pulso) { const k2 = (t - sat.pulso) / 380; if (k2 < 1) r = r2 * (1 + .28 * Math.sin(k2 * Math.PI)); else sat.pulso = 0; }
      sat.r = r;
    }
    satGota.setAttribute("cx", sat.x); satGota.setAttribute("cy", sat.y); satGota.setAttribute("r", Math.max(0, sat.r));
    satHueco.setAttribute("cx", st.x); satHueco.setAttribute("cy", st.y);
    satCuello.setAttribute("d", puente(R, sat.r, [st.x, st.y], [sat.x, sat.y]));
    satBrillo.setAttribute("cx", sat.x - sat.r * .32); satBrillo.setAttribute("cy", sat.y - sat.r * .45);
    satBrillo.setAttribute("rx", sat.r * .4); satBrillo.setAttribute("ry", sat.r * .2);
    satNum.setAttribute("x", sat.x); satNum.setAttribute("y", sat.y + .5);
    satNum.textContent = sat.r > 6.5 && Math.hypot(sat.x - st.x, sat.y - st.y) > R ? (sat.n > 9 ? "9+" : sat.n) : "";
  }

  // ---------- Bucle de animación ----------
  let tPrev = 0;
  function frame(t) {
    if (!montado) return;
    const dt = Math.min(.033, Math.max(.001, (t - tPrev) / 1000)); tPrev = t;

    // Posición
    if (st.arrastre) {
      const ix = (st.px - st.x) / dt, iy = (st.py - st.y) / dt;
      st.vx += (ix - st.vx) * .35; st.vy += (iy - st.vy) * .35;
      st.x = st.px; st.y = st.py;
    } else if (st.tx != null) {
      const k = 170, c = reducido ? 2 * Math.sqrt(170) : 2 * Math.sqrt(170) * .62;
      st.vx += (k * (st.tx - st.x) - c * st.vx) * dt; st.vy += (k * (st.ty - st.y) - c * st.vy) * dt;
      st.x += st.vx * dt; st.y += st.vy * dt;
      if (Math.hypot(st.tx - st.x, st.ty - st.y) < .3 && Math.hypot(st.vx, st.vy) < 8) {
        st.x = st.tx; st.y = st.ty; st.vx = st.vy = 0; st.tx = st.ty = null;
      }
    } else { st.vx *= .8; st.vy *= .8; }

    // Deformación tipo mercurio: se estira con la velocidad y rebota al frenar
    const vel = Math.hypot(st.vx, st.vy);
    if (!reducido) {
      if (st.arrastre || st.tx != null) {
        if (vel > 30) st.eje = Math.atan2(st.vy, st.vx);
        st.s += (Math.min(.42, vel * .00045) - st.s) * .3; st.sv = 0;
      } else {
        st.sv += (-300 * st.s - 7 * st.sv) * dt; st.s += st.sv * dt;
      }
      st.s = Math.max(-.3, Math.min(.45, st.s));
      st.pv += (-260 * st.p - 9 * st.pv) * dt; st.p += st.pv * dt;
    } else { st.s = 0; st.p = 0; }
    st.lift += (st.liftT - st.lift) * .18;

    const u = 1 + st.lift * .07 + st.p * .06;
    const def = `rotate(${st.eje}rad) scale(${(1 + st.s) * u}, ${u / (1 + st.s)}) rotate(${-st.eje}rad)`;
    gota.style.transform = `translate(${st.x - R}px, ${st.y - R}px)`;
    cuerpo.style.transform = def;
    sombra.style.transform = `translate(${st.x - R + 3 + st.lift * 7}px, ${st.y - R + 5 + st.lift * 13}px) ${def} scale(${1 + st.lift * .22})`;
    sombra.style.opacity = 1 - st.lift * .45;

    // Mirada
    if (estado === "dormida") { st.mirTX = 0; st.mirTY = 1; }
    else if (estado === "pensando") { st.mirTX = 3 + Math.sin(t / 900) * 1.1; st.mirTY = -3.2 + Math.cos(t / 1300) * .6; }
    else if (st.arrastre && vel > 60) { st.mirTX = st.vx / vel * 3; st.mirTY = st.vy / vel * 2.6; }
    else if (t - st.ultimoMirar > 2600) {   // vuelve al frente, con algún vistazo de vez en cuando
      if (t > st.proxVistazo) {
        st.vistazo = [(Math.random() * 2 - 1) * 2.6, (Math.random() * 2 - 1.3) * 1.8];
        st.proxVistazo = t + 3800 + Math.random() * 4200; st.finVistazo = t + 900;
      }
      [st.mirTX, st.mirTY] = t < st.finVistazo ? st.vistazo : [0, 0];
    }
    st.mirX += (st.mirTX - st.mirX) * .16; st.mirY += (st.mirTY - st.mirY) * .16;
    ojosEl.style.transform = `translate(${st.mirX}px, ${st.mirY}px)`;

    pasoSatelite(t, dt);
    raf = requestAnimationFrame(frame);
  }

  // ---------- Visibilidad: se oculta mientras se carga una observación (ahí abajo está Guardar) ----------
  function visibilidad() {
    if (!capa) return;
    const oculto = ["nueva-obs", "pre-nueva-obs"].includes(state.route) || $("#screen-app")?.classList.contains("hidden");
    capa.classList.toggle("hidden", !!oculto);
    document.body.classList.toggle("con-gota", !oculto);
  }

  // Ánimo según las reglas + gotita con los avisos urgentes sin leer
  function actualizarGota() {
    if (!ultimo || !gota) return;
    ponerAnimo(ultimo.mood);
    actualizarSatelite(nuevosDe(ultimo).length);
  }

  // ---------- Burbuja de saludo ----------
  function mostrarBurbuja(html) {
    if (!bur || capa.classList.contains("hidden")) return;
    $("#gota-burbuja-txt").innerHTML = html;
    const bw = bur.offsetWidth, bh = bur.offsetHeight;
    let left = st.x > W() / 2 ? st.x + R - bw : st.x - R;
    left = Math.max(12, Math.min(W() - 12 - bw, left));
    let top = st.y - R - 12 - bh;
    if (top < 12) top = st.y + R + 14;
    bur.style.left = left + "px"; bur.style.top = top + "px";
    bur.style.transformOrigin = (st.x > W() / 2 ? "100% " : "0% ") + (top < st.y ? "100%" : "0%");
    bur.classList.add("visible");
    clearTimeout(timerBurbuja);
    timerBurbuja = setTimeout(ocultarBurbuja, 12000);
  }
  function ocultarBurbuja() { bur?.classList.remove("visible"); }

  // ---------- Preguntale a Gota: preguntas y respuestas sobre la app (lista en gota-faq.js) ----------
  const FAQ = window.GOTA_FAQ || [];
  const VACIAS = new Set(("el la los las un una unos unas de del al a en y o u que como me mi mis te tu tus se lo le les " +
    "por para con sin es son hay donde cuando cual cuales quien hago puedo tengo hacer ver veo esta este esto eso ese " +
    "su sus ya no si mas muy algo alguna alguno favor gota hola").split(" "));
  const normalizar = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ").trim();
  const palabrasDe = (s) => normalizar(s).split(/\s+/).filter((w) => w && !VACIAS.has(w));
  // Dos palabras "se parecen" si son iguales o comparten la raíz (cargo/cargar, video/videos, observo/observación)
  const parecido = (a, b) => {
    if (a === b) return true;
    const n = Math.min(a.length, b.length);
    if (n < 4) return false;
    const k = Math.max(4, n - 2);
    return a.slice(0, k) === b.slice(0, k);
  };
  function buscarFAQ(texto) {
    const q = palabrasDe(texto);
    if (!q.length) return [];
    const tiene = (w) => q.some((t) => parecido(t, w));
    return FAQ.map((f, i) => {
      let puntos = 0;
      (f.claves || []).forEach((c) => {   // una frase clave suma si están todas sus palabras
        const ws = palabrasDe(c);
        if (ws.length && ws.every(tiene)) puntos += 1 + ws.length;
      });
      palabrasDe(f.pregunta).forEach((w) => { if (tiene(w)) puntos += 1; });
      return { i, puntos };
    }).filter((r) => r.puntos > 0).sort((a, b) => b.puntos - a.puntos);
  }

  let ultimaPregunta = "";
  function htmlFAQ() {
    const frecuentes = FAQ.map((f, i) => ({ f, i })).filter((x) => x.f.frecuente);
    return `<div class="gota-faq" id="gota-faq">
      <div class="gota-faq-tit">Preguntale a Gota</div>
      <form class="gota-faq-form" id="gota-faq-form" autocomplete="off">
        <input id="gota-faq-q" type="text" maxlength="200" placeholder="Ej: ¿cómo subo el video inicial?" aria-label="Escribí tu pregunta">
        <button class="btn primary sm" type="submit">Preguntar</button>
      </form>
      <div id="gota-faq-resp" aria-live="polite"></div>
      <div class="gota-chips gota-faq-frec">${frecuentes.map(({ f, i }) =>
        `<button type="button" class="gota-chip" data-faq="${i}">${esc(f.pregunta)}</button>`).join("")}</div>
    </div>`;
  }
  function respuestaHTML(i) {
    const f = FAQ[i], a = f.accion;
    const conBoton = a && (!a.roles || a.roles.includes(state.profile?.rol));
    return `<div class="gota-faq-r">
      <div class="gota-faq-p">${esc(f.pregunta)}</div>
      <div class="gota-faq-a">${f.respuesta}</div>
      ${conBoton ? `<button type="button" class="btn agua sm" data-faq-ir="${i}" style="margin-top:8px">${esc(a.label)} →</button>` : ""}
    </div>`;
  }
  const sinRespuestaHTML = () => `<div class="gota-faq-r"><div class="gota-faq-a">
    Todavía no sé responder eso. ${state.profile?.rol === "admin"
      ? "La pregunta quedó registrada en la solapa <b>Admin.</b>"
      : "Le pasé tu pregunta al administrador para sumarla a mis respuestas. Si es urgente, escribile desde <b>💬 Mensajes</b> en la ficha del alumno."}
  </div></div>`;
  function mostrarRespuesta(html) {
    const c = $("#gota-faq-resp");
    if (!c) return;
    c.innerHTML = html;
    cablearFAQ(c);
    c.scrollIntoView({ behavior: reducido ? "auto" : "smooth", block: "nearest" });
  }
  // Responde directo si está segura; si duda, sugiere las más parecidas; si no sabe, lo registra
  function responder(texto) {
    const r = buscarFAQ(texto), top = r[0], segundo = r[1]?.puntos || 0;
    const segura = top && (
      (top.puntos >= 4 && top.puntos >= segundo * 1.3) ||   // coincide bien y le gana a las demás
      (top.puntos >= 3 && top.puntos >= segundo * 2) ||     // coincide menos, pero le saca mucha ventaja
      (top.puntos >= 2 && !segundo));                      // es la única posible
    if (segura) return mostrarRespuesta(respuestaHTML(top.i));
    if (top && top.puntos >= 2) {
      return mostrarRespuesta(`<div class="gota-faq-r">
        <div class="gota-faq-a">¿Quisiste preguntar alguna de estas?</div>
        <div class="gota-chips">${r.slice(0, 3).map((x) =>
          `<button type="button" class="gota-chip" data-faq="${x.i}">${esc(FAQ[x.i].pregunta)}</button>`).join("")}</div>
        <button type="button" class="gota-faq-ninguna" data-faq-ninguna>Ninguna de estas</button>
      </div>`);
    }
    registrarPregunta(texto);
    mostrarRespuesta(sinRespuestaHTML());
  }
  // Guarda la pregunta que Gota no supo contestar (el admin la ve en la solapa Admin.)
  function registrarPregunta(texto) {
    const t = String(texto || "").trim().slice(0, 500);
    if (!t || !state.profile) return;
    supa.from("gota_preguntas").insert({ usuario_id: state.profile.id, pregunta: t })
      .then(({ error }) => { if (error) console.warn("Gota: no se pudo registrar la pregunta:", error.message); });
  }
  // "Llevame ahí": va a la solapa indicada y, si corresponde, toca el botón al llegar
  async function llevarA(a) {
    cerrarModal();
    if (a.route) navegar(a.route);
    if (!a.click) return;
    for (let k = 0; k < 40; k++) {
      const el = document.querySelector(a.click);
      if (el) { el.click(); return; }
      await new Promise((res) => setTimeout(res, 75));
    }
  }
  function cablearFAQ(cont) {
    if (!cont) return;
    cont.querySelectorAll("[data-faq]").forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.faq);
      const q = $("#gota-faq-q"); if (q) q.value = FAQ[i].pregunta;
      mostrarRespuesta(respuestaHTML(i));
    }));
    cont.querySelectorAll("[data-faq-ir]").forEach((b) => b.addEventListener("click", () => llevarA(FAQ[Number(b.dataset.faqIr)].accion)));
    cont.querySelectorAll("[data-faq-ninguna]").forEach((b) => b.addEventListener("click", () => {
      registrarPregunta(ultimaPregunta);
      mostrarRespuesta(sinRespuestaHTML());
    }));
  }

  // ---------- Panel ----------
  function htmlCard(c, vistos) {
    const nuevo = c.prio === 1 && vistos && !vistos.has(claveCard(c));
    const chips = (c.alumnos || []).slice(0, MAX_CHIPS).map((a) =>
      `<button class="gota-chip" ${a.pre ? `data-pre="${a.pre}"` : `data-al="${a.id}"`} ${a.chat ? 'data-chat="1"' : ""}>
        ${esc(a.nombre)}${a.extra ? ` <span>${esc(a.extra)}</span>` : ""}</button>`).join("");
    const mas = (c.alumnos || []).length > MAX_CHIPS ? `<span class="small muted">+${c.alumnos.length - MAX_CHIPS} más</span>` : "";
    return `<div class="gota-card p${c.prio}">
      <div class="gota-card-tit">${esc(c.titulo)}${nuevo ? ` <span class="gota-nuevo">Nuevo</span>` : ""}</div>
      <div class="gota-card-txt">${c.texto}</div>
      ${chips || mas ? `<div class="gota-chips">${chips}${mas}</div>` : ""}
      ${c.accion ? `<div style="margin-top:8px"><button class="btn agua sm" data-route="${c.accion.route}">${esc(c.accion.label)} →</button></div>` : ""}
    </div>`;
  }

  function pintarPanel(res) {
    const vistos = leerVistos();
    const hayNuevos = res && nuevosDe(res).length > 0;
    const mood = res ? res.mood : "pensando";
    abrirModal(`<div class="gota-panel">
      <div class="gota-head">${esferaHTML(mood)}
        <div><h3 style="margin:0">Gota</h3><div class="small muted">${FRASE_MOOD[mood]}</div></div></div>
      ${res ? (res.cards.length ? res.cards.map((c) => htmlCard(c, vistos)).join("") : `<p class="muted">No tengo avisos por ahora.</p>`)
            : `<p class="muted">Un segundito…</p>`}
      ${res ? `<p class="small muted" style="margin:4px 0 0">Tip: mantené presionada a Gota para moverla a donde te quede más cómoda.
        ${leerPos() ? `<button class="btn ghost sm" id="gota-reubicar" style="margin-left:4px">Volver a su lugar</button>` : ""}</p>` : ""}
      ${res ? htmlFAQ() : ""}
      <div class="modal-actions">
        ${hayNuevos ? `<button class="btn ghost" id="gota-leido">✓ Marcar como leído</button>` : ""}
        <button class="btn primary" id="gota-cerrar">Cerrar</button>
      </div>
    </div>`);
    $("#modal-root .modal")?.classList.add("modal-gota");
    $("#gota-cerrar").addEventListener("click", cerrarModal);
    // Marca como leído sin rearmar el panel (así no salta al principio ni repite la animación)
    $("#gota-leido")?.addEventListener("click", (e) => {
      marcarLeido(); actualizarGota();
      $("#modal-root").querySelectorAll(".gota-nuevo").forEach((x) => x.remove());
      e.currentTarget.remove();
      toast("Listo: avisos marcados como leídos ✓", "ok");
    });
    $("#gota-reubicar")?.addEventListener("click", () => {
      guardarPos(null); const c = casa(); st.tx = c.x; st.ty = c.y;
      cerrarModal(); toast("Gota volvió a su lugar", "ok");
    });
    // Preguntale a Gota
    $("#gota-faq-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const t = $("#gota-faq-q").value.trim();
      if (t) { ultimaPregunta = t; responder(t); }
    });
    cablearFAQ($("#modal-root .gota-faq-frec"));
    const root = $("#modal-root");
    root.querySelectorAll(".gota-chip[data-al], .gota-chip[data-pre]").forEach((b) => b.addEventListener("click", () => {
      cerrarModal();
      const scrollTo = b.dataset.chat ? "chat-box" : null;
      if (b.dataset.pre) navegar("pre-alumno", { preId: Number(b.dataset.pre), scrollTo });
      else navegar("alumno", { alumnoId: Number(b.dataset.al), scrollTo });
    }));
    root.querySelectorAll("[data-route]").forEach((b) => b.addEventListener("click", () => {
      cerrarModal(); navegar(b.dataset.route);
    }));
  }

  async function abrirPanel() {
    ocultarBurbuja();
    actividad();
    setEstado("pensando");   // piensa mientras busca los datos
    pintarPanel(null);
    try {
      await cargarNotificaciones();
      ultimo = await calcular();
      actualizarGota();
      pintarPanel(ultimo);
    } catch (e) {
      console.error(e);
      setEstado(expresionBase);
      cerrarModal(); toast("Gota no pudo leer los datos: " + (e.message || e), "err");
    }
  }

  async function refrescar() {
    if (!montado || !state.profile) return;
    try { ultimo = await calcular(); actualizarGota(); } catch (e) { console.error(e); }
  }

  // ---------- Arranque (lo llama app.js al entrar) ----------
  async function iniciar(opts = {}) {
    const rol = state.profile?.rol;
    if (rol !== "coordinador" && rol !== "admin") { detener(); return; }
    montar(); visibilidad();
    try { ultimo = await calcular(); } catch (e) { console.error(e); return; }
    actualizarGota();
    if (opts.saludar !== false && !saludoHecho) {
      saludoHecho = true;
      setTimeout(() => mostrarBurbuja(ultimo.saludo), opts.demora ?? 1500);
    }
  }

  function detener() {
    cancelAnimationFrame(raf);
    [timerRefresco, timerVida].forEach(clearInterval);
    [timerBurbuja, timerParpadeo, timerLargo].forEach(clearTimeout);
    document.removeEventListener("pointermove", alPuntero);
    document.removeEventListener("pointerdown", alPuntero);
    document.removeEventListener("keydown", actividad);
    capa?.remove();
    capa = gota = bur = null;
    document.body.classList.remove("con-gota");
    montado = false; saludoHecho = false; ultimo = null;
    Object.assign(sat, { n: 0, vis: false, tween: null, pulso: 0 });
    estado = "tranquila"; expresionBase = "tranquila"; campanaAntes = null;
    vistos = null;   // si entra otra persona en este dispositivo, se cargan las suyas
  }

  // Cada cambio de pantalla actualiza si Gota se ve o no
  const navOriginal = window.navegar;
  if (typeof navOriginal === "function") {
    window.navegar = function (...args) { const r = navOriginal.apply(this, args); visibilidad(); return r; };
  }

  window.Gota = { iniciar, detener, abrir: abrirPanel, refrescar, avatar: esferaHTML, _calcular: calcular };

  // Si la app ya estaba adentro cuando cargó este archivo, arrancamos sin saludo
  if (state?.profile && !$("#screen-app")?.classList.contains("hidden")) iniciar({ saludar: false });
})();
