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

  // ---------- Avatar: gotita en pixel art 16×16 (estilo 16 bits), con expresiones ----------
  // o = contorno · b = cuerpo · s = sombra · h = brillo · m = ojos/boca · c = cachetes · y = destellos · w = gotita de sudor
  const PALETA = { o: "#0E1E35", b: "#57BBFF", s: "#2E9BE8", h: "#E6F6FF", m: "#0E1E35", c: "#FF9DB0", y: "#FFD34D", w: "#BDE6FF" };
  const BASE = [
    "................",
    ".......oo.......",
    "......obbo......",
    "......ohbo......",
    ".....ohbbbo.....",
    "....ohbbbbbo....",
    "...ohbbbbbbbo...",
    "..ohbbbbbbbbbo..",
    "..obbbbbbbbbbo..",
    "..obbbbbbbbbbo..",
    "..obbbbbbbbbso..",
    "..obbbbbbbbsso..",
    "...obbbbbbsso...",
    "....oooooooo....",
    ".....oo..oo.....",
    "................",
  ];
  function avatarGota(mood = "feliz", size = 64) {
    const g = BASE.map((r) => r.split(""));
    const pon = (pts, ch) => pts.forEach(([r, c]) => (g[r][c] = ch));
    const ojos = [[8, 5], [9, 5], [8, 10], [9, 10]];
    if (mood === "fiesta") {
      pon([[9, 4], [8, 5], [9, 6], [9, 9], [8, 10], [9, 11]], "m");            // ojitos felices ^ ^
      pon([[10, 6], [10, 7], [10, 8], [10, 9], [11, 7], [11, 8]], "m");      // boca abierta
      pon([[1, 13], [2, 12], [2, 13], [2, 14], [3, 13], [4, 2]], "y");        // destellos
    } else if (mood === "preocupada") {
      pon(ojos, "m");
      pon([[10, 7], [10, 8], [11, 6], [11, 9]], "m");                          // boca para abajo
      pon([[5, 14], [6, 14]], "w");                                           // gotita de sudor
    } else if (mood === "pensando") {
      pon([[7, 5], [8, 5], [7, 10], [8, 10]], "m");                            // ojos mirando hacia arriba
      pon([[10, 8], [10, 9]], "m");                                           // boquita de costado
    } else {
      pon(ojos, "m");
      pon([[10, 6], [10, 9], [11, 7], [11, 8]], "m");                          // sonrisa
    }
    if (mood !== "pensando") pon([[10, 4], [10, 11]], "c");
    // Un rectángulo por cada tramo horizontal del mismo color
    let rects = "";
    g.forEach((fila, y) => {
      let x = 0;
      while (x < 16) {
        const ch = fila[x];
        if (ch === ".") { x++; continue; }
        let w = 1;
        while (x + w < 16 && fila[x + w] === ch) w++;
        rects += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${PALETA[ch]}"/>`;
        x += w;
      }
    });
    return `<svg class="gota-svg" viewBox="0 0 16 16" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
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
      const sinObs = rs.filter((r) => !r.aprobado && (!r.n_obs || (r.ultima_fecha && diasDesde(r.ultima_fecha) >= DIAS_SIN_OBSERVAR))).length;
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

  // ---------- Avisos ya vistos ("Marcar como leído") ----------
  // Cada aviso urgente tiene una "huella" (qué alumnos, qué mensajes, cuántos aprobados…).
  // Al marcar como leído se guardan las huellas; si un aviso cambia, vuelve a contar como nuevo.
  const claveCard = (c) => c.clave || `${c.titulo}|${(c.alumnos || []).map((a) => a.id ?? "p" + a.pre).sort().join(",")}`;
  const vistosKey = () => "gota-vistos-" + (state.profile?.id || "");
  const leerVistos = () => {
    try { return new Set(JSON.parse(localStorage.getItem(vistosKey())) || []); } catch (_) { return new Set(); }
  };
  const nuevosDe = (res) => {
    const v = leerVistos();
    return (res?.cards || []).filter((c) => c.prio === 1 && !v.has(claveCard(c)));
  };
  function marcarLeido() {
    const claves = (ultimo?.cards || []).filter((c) => c.prio === 1).map(claveCard);
    try { localStorage.setItem(vistosKey(), JSON.stringify(claves)); } catch (_) {}
  }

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
      <button class="gota-btn" id="gota-btn" aria-label="Abrir a Gota, tu asistente" title="Gota, tu asistente (mantené presionado para moverla)">
        <span id="gota-cara">${avatarGota("feliz", 64)}</span>
        <span class="gota-badge hidden" id="gota-badge"></span>
      </button>`;
    document.body.appendChild(wrap);
    habilitarArrastre($("#gota-btn"), wrap);
    $("#gota-burbuja").addEventListener("click", abrirPanel);
    $("#gota-x").addEventListener("click", (e) => { e.stopPropagation(); ocultarBurbuja(); });
    aplicarPos();
    clearInterval(timerRefresco);
    timerRefresco = setInterval(() => refrescar(), REFRESCO_MS);
  }

  // ---------- Mover a Gota: mantener presionado y arrastrar (dedo o mouse) ----------
  // La posición se guarda en este dispositivo, como proporción de la pantalla (sirve al girar el celu).
  const POS_KEY = "gota-pos", TAM = 66, MARGEN = 8, ESPERA_MS = 380;
  const leerPos = () => { try { return JSON.parse(localStorage.getItem(POS_KEY)); } catch (_) { return null; } };
  const guardarPos = (p) => {
    try { p ? localStorage.setItem(POS_KEY, JSON.stringify(p)) : localStorage.removeItem(POS_KEY); } catch (_) {}
  };
  const acotar = (v, max) => Math.min(max - TAM - MARGEN, Math.max(MARGEN, v));

  function ponerEn(w, x, y) {
    w.classList.add("g-movida");
    w.style.left = x + "px"; w.style.top = y + "px";
    w.classList.toggle("g-arriba", y + TAM / 2 < innerHeight * 0.4);   // la burbuja sale para abajo
    w.classList.toggle("g-izq", x + TAM / 2 < innerWidth / 2);         // la burbuja sale para la derecha
  }

  function aplicarPos() {
    const w = document.getElementById("gota");
    if (!w) return;
    const p = leerPos();
    if (!p) {   // lugar original: abajo a la derecha
      w.style.left = w.style.top = "";
      w.classList.remove("g-movida", "g-arriba", "g-izq");
      return;
    }
    ponerEn(w, acotar(p.x * innerWidth - TAM / 2, innerWidth), acotar(p.y * innerHeight - TAM / 2, innerHeight));
  }
  window.addEventListener("resize", aplicarPos);

  function habilitarArrastre(btn, w) {
    let timer = null, arrastrando = false, ini = null, offset = null, recien = false;
    btn.addEventListener("contextmenu", (e) => e.preventDefault());   // sin menú del toque largo
    btn.addEventListener("pointerdown", (e) => {
      if (e.button) return;   // solo botón principal / dedo
      ini = { x: e.clientX, y: e.clientY };
      const r = w.getBoundingClientRect();
      offset = { x: e.clientX - r.left, y: e.clientY - r.top };
      clearTimeout(timer);
      timer = setTimeout(() => {   // toque largo → modo arrastre
        arrastrando = true;
        w.classList.add("g-arrastrando");
        ocultarBurbuja();
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        navigator.vibrate?.(15);
      }, ESPERA_MS);
    });
    btn.addEventListener("pointermove", (e) => {
      if (!ini) return;
      if (!arrastrando) {
        // Si el dedo se corrió antes del toque largo, no era para mover
        if (Math.hypot(e.clientX - ini.x, e.clientY - ini.y) > 10) { clearTimeout(timer); ini = null; }
        return;
      }
      e.preventDefault();
      ponerEn(w, acotar(e.clientX - offset.x, innerWidth), acotar(e.clientY - offset.y, innerHeight));
    });
    const soltar = () => {
      clearTimeout(timer);
      if (arrastrando) {
        const r = w.getBoundingClientRect();
        guardarPos({ x: (r.left + TAM / 2) / innerWidth, y: (r.top + TAM / 2) / innerHeight });
        w.classList.remove("g-arrastrando");
        recien = true; setTimeout(() => (recien = false), 350);   // que soltarla no abra el panel
      }
      arrastrando = false; ini = null;
    };
    btn.addEventListener("pointerup", soltar);
    btn.addEventListener("pointercancel", soltar);
    btn.addEventListener("click", (e) => {
      if (recien) { e.preventDefault(); return; }
      abrirPanel();
    });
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
    $("#gota-cara").innerHTML = avatarGota(ultimo.mood, 64);
    const b = $("#gota-badge");
    const n = nuevosDe(ultimo).length;   // solo avisos urgentes que todavía no marcaste como leídos
    if (n) { b.textContent = n; b.classList.remove("hidden"); }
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

  function htmlCard(c, vistos) {
    const nuevo = c.prio === 1 && vistos && !vistos.has(claveCard(c));
    const chips = (c.alumnos || []).slice(0, MAX_CHIPS).map((a) =>
      `<button class="gota-chip" ${a.pre ? `data-pre="${a.pre}"` : `data-al="${a.id}"`} ${a.chat ? 'data-chat="1"' : ""}>
        ${esc(a.nombre)}${a.extra ? ` <span>${esc(a.extra)}</span>` : ""}</button>`).join("");
    const mas = (c.alumnos || []).length > MAX_CHIPS ? `<span class="small muted">+${c.alumnos.length - MAX_CHIPS} más</span>` : "";
    return `<div class="gota-card p${c.prio}">
      <div class="gota-card-tit">${c.icono} ${esc(c.titulo)}${nuevo ? ` <span class="gota-nuevo">Nuevo</span>` : ""}</div>
      <div class="gota-card-txt">${c.texto}</div>
      ${chips || mas ? `<div class="gota-chips">${chips}${mas}</div>` : ""}
      ${c.accion ? `<div style="margin-top:8px"><button class="btn agua sm" data-route="${c.accion.route}">${esc(c.accion.label)} →</button></div>` : ""}
    </div>`;
  }

  function pintarPanel(res) {
    const vistos = leerVistos();
    const hayNuevos = res && nuevosDe(res).length > 0;
    abrirModal(`<div class="gota-panel">
      <div class="gota-head">${avatarGota(res ? res.mood : "pensando", 64)}
        <div><h3 style="margin:0">Gota</h3><div class="small muted">${FRASE_MOOD[res ? res.mood : "pensando"]}</div></div></div>
      ${res ? (res.cards.length ? res.cards.map((c) => htmlCard(c, vistos)).join("") : `<p class="muted">No tengo avisos por ahora.</p>`)
            : `<p class="muted">Un segundito…</p>`}
      ${res ? `<p class="small muted" style="margin:4px 0 0">👆 Tip: mantené presionada a Gota para moverla a donde te quede más cómoda.
        ${leerPos() ? `<button class="btn ghost sm" id="gota-reubicar" style="margin-left:4px">📍 Volver a su lugar</button>` : ""}</p>` : ""}
      <div class="modal-actions">
        ${hayNuevos ? `<button class="btn ghost" id="gota-leido">✓ Marcar como leído</button>` : ""}
        <button class="btn primary" id="gota-cerrar">Cerrar</button>
      </div>
    </div>`);
    $("#gota-cerrar").addEventListener("click", cerrarModal);
    $("#gota-leido")?.addEventListener("click", () => {
      marcarLeido(); pintarBoton(); pintarPanel(ultimo);
      toast("Listo: avisos marcados como leídos ✓", "ok");
    });
    $("#gota-reubicar")?.addEventListener("click", () => {
      guardarPos(null); aplicarPos(); cerrarModal(); toast("Gota volvió a su lugar", "ok");
    });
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
