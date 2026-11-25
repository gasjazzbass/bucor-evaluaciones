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

  // ---------- Avatar: una gota con carita, con distintas expresiones ----------
  function avatarGota(mood = "feliz", size = 56) {
    const uid = "gg" + Math.random().toString(36).slice(2, 8);
    const ojos = mood === "fiesta"
      ? `<path d="M21 40 q4 -5 8 0" class="gt-l"/><path d="M35 40 q4 -5 8 0" class="gt-l"/>`
      : `<ellipse cx="25" cy="39" rx="3.4" ry="4.2" fill="#0E1E35"/><ellipse cx="39" cy="39" rx="3.4" ry="4.2" fill="#0E1E35"/>
         <circle cx="26.3" cy="37.3" r="1.3" fill="#fff"/><circle cx="40.3" cy="37.3" r="1.3" fill="#fff"/>`;
    const cejas = mood === "preocupada"
      ? `<path d="M21 33.5 l7 -2.6" class="gt-l"/><path d="M43 33.5 l-7 -2.6" class="gt-l"/>`
      : mood === "pensando" ? `<path d="M35 32 q4 -2.5 8 0" class="gt-l"/>` : "";
    const boca = {
      feliz:      `<path d="M26 47 q6 6 12 0" class="gt-l"/>`,
      fiesta:     `<path d="M25 46 q7 10 14 0 z" fill="#0E1E35"/><path d="M28.5 49.5 q3.5 2.5 7 0" fill="#ff8a9a"/>`,
      preocupada: `<path d="M27 50 q5 -4 10 0" class="gt-l"/>`,
      pensando:   `<path d="M28 49 h8" class="gt-l"/>`,
    }[mood] || "";
    const extra = mood === "fiesta"
      ? `<path d="M52 8 l1.6 3.6 3.6 1.6 -3.6 1.6 -1.6 3.6 -1.6 -3.6 -3.6 -1.6 3.6 -1.6z" fill="#ffd34d"/>
         <path d="M9 16 l1 2.3 2.3 1 -2.3 1 -1 2.3 -1 -2.3 -2.3 -1 2.3 -1z" fill="#ffd34d"/>`
      : mood === "preocupada"
      ? `<path d="M48 27 q2.6 3.6 0 6 q-2.6 -2.4 0 -6z" fill="#dff3ff" stroke="#1b7cc4" stroke-width=".8"/>` : "";
    return `<svg class="gota-svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
      <defs><linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#9ad8ff"/><stop offset="1" stop-color="#2E9BE8"/></linearGradient></defs>
      <path d="M32 3 C32 3 11 27 11 40 a21 21 0 0 0 42 0 C53 27 32 3 32 3 Z" fill="url(#${uid})" stroke="#1b7cc4" stroke-width="1.5"/>
      <path d="M20.5 27 q3.5 -8 8.5 -13" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none" opacity=".75"/>
      <circle cx="18.5" cy="45.5" r="3.1" fill="#ff8a9a" opacity=".55"/><circle cx="45.5" cy="45.5" r="3.1" fill="#ff8a9a" opacity=".55"/>
      ${cejas}${ojos}${boca}${extra}
    </svg>`;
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
    const enSeguimiento = rows.filter((r) => !r.aprobado);
    const aprob = rows.filter((r) => r.aprobado).length;

    // 1) Mensajes del administrador sin leer
    const sinLeer = state.notifs.filter((n) => !n.leida && n.tipo === "mensaje" && n.alumno_id);
    if (sinLeer.length) {
      const porAlumno = [...new Set(sinLeer.map((n) => Number(n.alumno_id)))];
      cards.push({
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
    const faltanCierre = rows.filter((r) => r.aprobado && (!vMap[r.alumno_id] || vMap[r.alumno_id] === "rechazado"));
    if (faltanCierre.length) {
      cards.push({
        prio: 1, icono: "📹", titulo: "Videos de cierre por subir",
        texto: `${plural(faltanCierre.length, "alumno aprobado necesita", "alumnos aprobados necesitan")} sus 2 videos para la verificación (o volver a subirlos si fueron rechazados).`,
        corto: `hay ${plural(faltanCierre.length, "alumno aprobado", "alumnos aprobados")} esperando sus videos de cierre 📹`,
        alumnos: faltanCierre.map((r) => ({ id: r.alumno_id, nombre: r.nombre, extra: vMap[r.alumno_id] === "rechazado" ? "rechazado" : "" })),
      });
    }
    const faltanInicial = rows.filter((r) => r.n_obs > 0 && (!iMap[r.alumno_id] || iMap[r.alumno_id] === "rechazado"));
    if (faltanInicial.length) {
      cards.push({
        prio: 2, icono: "🎬", titulo: "Video inicial por subir",
        texto: `${plural(faltanInicial.length, "alumno no tiene", "alumnos no tienen")} el video inicial cargado (o fue rechazado).`,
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
    const obsMap = await traerObs(rows.filter((r) => !r.aprobado).map((r) => r.alumno_id));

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
      const sinObs = rs.filter((r) => !r.aprobado && (!r.n_obs || (r.ultima_fecha && diasDesde(r.ultima_fecha) >= DIAS_SIN_OBSERVAR))).length;
      const rt = ritmo(trim, ap, m.sedeAprob, rs.length);
      return { sede: s, coord: (profs || []).find((p) => p.sede_id === s.id), n: rs.length, ap, sinObs, rt };
    });
    const atrasadas = porSede.filter((p) => p.rt?.atrasado);
    if (atrasadas.length) {
      cards.push({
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
        prio: r.atrasado ? 1 : 3, icono: r.cumplido ? "🏆" : "📈", titulo: "Ritmo general del grupo",
        texto: `Pasó el <b>${r.pctTiempo}%</b> del trimestre y el grupo lleva <b>${aprob} de ${m.grupoAprob}</b> aprobados (${r.pctMeta}% de la meta).
          ${r.proy != null && !r.cumplido ? ` A este ritmo cerraría con unos <b>${r.proy}</b>.` : ""}`,
        corto: r.atrasado ? `el grupo viene por debajo de la meta: ${aprob} de ${m.grupoAprob} aprobados ⏱️` : null,
      });
    }

    // 5) Ítems flojos del grupo general
    const flojos = itemsFlojos(rows.filter((x) => !x.aprobado), obsMap);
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

  const calcular = () => (state.profile?.rol === "admin" ? calcularAdmin() : calcularCoordinador());

  // ============================================================
  //  INTERFAZ · botón flotante, burbuja de saludo y panel
  // ============================================================
  let montado = false, ultimo = null, saludoHecho = false, timerBurbuja = null, timerRefresco = null;

  function montar() {
    if (montado) return;
    montado = true;
    const wrap = document.createElement("div");
    wrap.id = "gota"; wrap.className = "no-print";
    wrap.innerHTML = `
      <div class="gota-burbuja hidden" id="gota-burbuja" role="status">
        <button class="gota-x" id="gota-x" aria-label="Cerrar">×</button>
        <div id="gota-burbuja-txt"></div>
      </div>
      <button class="gota-btn" id="gota-btn" aria-label="Abrir a Gota, tu asistente" title="Gota, tu asistente">
        <span id="gota-cara">${avatarGota("feliz", 58)}</span>
        <span class="gota-badge hidden" id="gota-badge"></span>
      </button>`;
    document.body.appendChild(wrap);
    $("#gota-btn").addEventListener("click", abrirPanel);
    $("#gota-burbuja").addEventListener("click", abrirPanel);
    $("#gota-x").addEventListener("click", (e) => { e.stopPropagation(); ocultarBurbuja(); });
    clearInterval(timerRefresco);
    timerRefresco = setInterval(() => refrescar(), REFRESCO_MS);
  }

  // Se oculta mientras se carga una observación (ahí abajo está el botón Guardar)
  function visibilidad() {
    const w = document.getElementById("gota");
    if (!w) return;
    const oculto = ["nueva-obs", "pre-nueva-obs"].includes(state.route) || $("#screen-app")?.classList.contains("hidden");
    w.classList.toggle("hidden", !!oculto);
    document.body.classList.toggle("con-gota", !oculto);
  }

  function pintarBoton() {
    if (!ultimo) return;
    $("#gota-cara").innerHTML = avatarGota(ultimo.mood, 58);
    const b = $("#gota-badge");
    if (ultimo.urgentes) { b.textContent = ultimo.urgentes; b.classList.remove("hidden"); }
    else b.classList.add("hidden");
  }

  function mostrarBurbuja(html) {
    const w = document.getElementById("gota");
    if (!w || w.classList.contains("hidden")) return;
    $("#gota-burbuja-txt").innerHTML = html;
    $("#gota-burbuja").classList.remove("hidden");
    clearTimeout(timerBurbuja);
    timerBurbuja = setTimeout(ocultarBurbuja, 12000);
  }
  function ocultarBurbuja() { $("#gota-burbuja")?.classList.add("hidden"); }

  function htmlCard(c) {
    const chips = (c.alumnos || []).slice(0, MAX_CHIPS).map((a) =>
      `<button class="gota-chip" ${a.pre ? `data-pre="${a.pre}"` : `data-al="${a.id}"`} ${a.chat ? 'data-chat="1"' : ""}>
        ${esc(a.nombre)}${a.extra ? ` <span>${esc(a.extra)}</span>` : ""}</button>`).join("");
    const mas = (c.alumnos || []).length > MAX_CHIPS ? `<span class="small muted">+${c.alumnos.length - MAX_CHIPS} más</span>` : "";
    return `<div class="gota-card p${c.prio}">
      <div class="gota-card-tit">${c.icono} ${esc(c.titulo)}</div>
      <div class="gota-card-txt">${c.texto}</div>
      ${chips || mas ? `<div class="gota-chips">${chips}${mas}</div>` : ""}
      ${c.accion ? `<div style="margin-top:8px"><button class="btn agua sm" data-route="${c.accion.route}">${esc(c.accion.label)} →</button></div>` : ""}
    </div>`;
  }

  function pintarPanel(res) {
    abrirModal(`<div class="gota-panel">
      <div class="gota-head">${avatarGota(res ? res.mood : "pensando", 64)}
        <div><h3 style="margin:0">Gota</h3><div class="small muted">${FRASE_MOOD[res ? res.mood : "pensando"]}</div></div></div>
      ${res ? (res.cards.length ? res.cards.map(htmlCard).join("") : `<p class="muted">No tengo avisos por ahora.</p>`)
            : `<p class="muted">Un segundito…</p>`}
      <div class="modal-actions"><button class="btn primary" id="gota-cerrar">Cerrar</button></div>
    </div>`);
    $("#gota-cerrar").addEventListener("click", cerrarModal);
    const root = $("#modal-root");
    root.querySelectorAll(".gota-chip").forEach((b) => b.addEventListener("click", () => {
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
    pintarPanel(null);   // "pensando" mientras busca los datos
    try {
      await cargarNotificaciones();
      ultimo = await calcular();
      pintarBoton();
      pintarPanel(ultimo);
    } catch (e) {
      console.error(e);
      cerrarModal(); toast("Gota no pudo leer los datos: " + (e.message || e), "err");
    }
  }

  async function refrescar() {
    if (!montado || !state.profile) return;
    try { ultimo = await calcular(); pintarBoton(); } catch (e) { console.error(e); }
  }

  // ---------- Arranque (lo llama app.js al entrar) ----------
  async function iniciar(opts = {}) {
    const rol = state.profile?.rol;
    if (rol !== "coordinador" && rol !== "admin") { detener(); return; }
    montar(); visibilidad();
    try { ultimo = await calcular(); } catch (e) { console.error(e); return; }
    pintarBoton();
    if (opts.saludar !== false && !saludoHecho) {
      saludoHecho = true;
      setTimeout(() => mostrarBurbuja(ultimo.saludo), opts.demora ?? 1500);
    }
  }

  function detener() {
    clearInterval(timerRefresco); clearTimeout(timerBurbuja);
    document.getElementById("gota")?.remove();
    document.body.classList.remove("con-gota");
    montado = false; saludoHecho = false; ultimo = null;
  }

  // Cada cambio de pantalla actualiza si Gota se ve o no
  const navOriginal = window.navegar;
  if (typeof navOriginal === "function") {
    window.navegar = function (...args) { const r = navOriginal.apply(this, args); visibilidad(); return r; };
  }

  window.Gota = { iniciar, detener, abrir: abrirPanel, refrescar, avatar: avatarGota, _calcular: calcular };

  // Si la app ya estaba adentro cuando cargó este archivo, arrancamos sin saludo
  if (state?.profile && !$("#screen-app")?.classList.contains("hidden")) iniciar({ saludar: false });
})();
