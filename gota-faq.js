/* ============================================================
   GOTA · Preguntas y respuestas sobre la app
   ------------------------------------------------------------
   Para sumar o corregir una respuesta, editá esta lista (no hace
   falta tocar gota.js). Cada pregunta tiene:
   - pregunta:  cómo se muestra.
   - claves:    palabras o frases con las que la gente la pregunta
                (sinónimos incluidos). Sin tildes ni mayúsculas.
   - respuesta: el texto (se puede usar <b>negrita</b>).
   - accion:    (opcional) botón "Llevame ahí": a qué solapa ir
                (route) y qué botón tocar al llegar (click).
                roles: para quién aparece el botón.
   - frecuente: si aparece como pregunta tocable.
   ============================================================ */
window.GOTA_FAQ = [
  // ---------- Alumnos ----------
  {
    pregunta: "¿Cómo cargo un alumno nuevo?",
    claves: ["alumno nuevo", "nuevo alumno", "cargar alumno", "agregar alumno", "sumar alumno", "crear alumno",
             "alta alumno", "dar de alta", "inscribir", "anotar alumno", "registrar alumno"],
    respuesta: "Entrá a <b>Mis alumnos</b> y tocá <b>＋ Nuevo alumno</b>. Completá nombre y apellido (obligatorio), edad, actividad y asistencia por semana, y tocá <b>Crear alumno</b>. El alumno queda en tu sede y en el trimestre activo.",
    accion: { label: "Cargar un alumno", route: "alumnos", click: "#btn-nuevo-alumno", roles: ["coordinador"] },
    frecuente: true,
  },
  {
    pregunta: "¿Por qué no me deja cargar alumnos?",
    claves: ["no me deja cargar", "no puedo cargar", "no deja agregar", "no puedo agregar", "trimestre activo",
             "no hay trimestre", "sin sede", "falta sede", "error al cargar", "no me deja crear"],
    respuesta: "Puede haber dos motivos: <b>no hay un trimestre activo</b> (lo activa el administrador desde la solapa Admin.) o <b>tu usuario no tiene una sede asignada</b>. En los dos casos, avisale al administrador para que lo resuelva.",
  },
  {
    pregunta: "¿Cómo edito o elimino un alumno?",
    claves: ["editar alumno", "modificar alumno", "cambiar datos", "corregir datos", "eliminar alumno", "borrar alumno",
             "sacar alumno", "dar de baja alumno", "datos del alumno", "cambiar nombre", "cambiar edad"],
    respuesta: "Abrí la ficha del alumno tocándolo en <b>Mis alumnos</b>. Abajo de todo están <b>✏️ Editar datos</b> y <b>🗑 Eliminar alumno</b>. Ojo: eliminar un alumno borra también todas sus observaciones y no se puede deshacer.",
    accion: { label: "Ir a Mis alumnos", route: "alumnos" },
  },
  {
    pregunta: "¿Cómo sé si un alumno cuenta como niño o como adulto?",
    claves: ["nino o adulto", "ninos", "adultos", "segmento", "color naranja", "color azul", "sin actividad",
             "actividad asignada", "cuenta como nino", "cuenta como adulto", "jovenes"],
    respuesta: "Depende de la <b>actividad</b> que tenga cargada: <i>Clases de natación para niños</i> cuenta como niño (recuadro naranja) y <i>para jóvenes y adultos</i>, como adulto (recuadro azul). Si un alumno figura en \"Sin actividad asignada\", entrá a su ficha → <b>Editar datos</b> y elegí la actividad.",
  },

  // ---------- Observaciones y calificación ----------
  {
    pregunta: "¿Cómo cargo una observación?",
    claves: ["cargar observacion", "nueva observacion", "observar alumno", "evaluar alumno",
             "calificar alumno", "cargar evaluacion", "nueva evaluacion", "registrar observacion", "cargar items"],
    respuesta: "Abrí la ficha del alumno y, en <b>Observaciones</b>, tocá <b>＋ Nueva</b>. Elegí fecha, día, horario e instructor, y calificá los <b>19 ítems</b> con NL, PL o L. El botón <b>Guardar</b> se habilita cuando están los 19 calificados, y abajo vas viendo el porcentaje en vivo.",
    accion: { label: "Ir a Mis alumnos", route: "alumnos" },
    frecuente: true,
  },
  {
    pregunta: "¿Qué significan NL, PL y L?",
    claves: ["nl", "pl", "no logrado", "parcialmente logrado", "logrado", "como califico", "calificacion",
             "que significa", "valores", "puntaje item", "cuanto vale"],
    respuesta: "<b>NL</b> = No logrado (vale 0) · <b>PL</b> = Parcialmente logrado (vale 0,5) · <b>L</b> = Logrado (vale 1). En cada observación se califican siempre los 19 ítems.",
    frecuente: true,
  },
  {
    pregunta: "¿Cómo se calcula el porcentaje?",
    claves: ["porcentaje", "como se calcula", "calculo", "formula", "promedio", "total", "suma puntos", "por ciento"],
    respuesta: "Se suman los valores de los 19 ítems (NL = 0, PL = 0,5, L = 1) y se divide por 19. Por ejemplo, 7 puntos → 7 ÷ 19 = <b>36,8%</b>. La app lo calcula sola mientras calificás.",
  },
  {
    pregunta: "¿Cuál es el objetivo de cada alumno y cuándo aprueba?",
    claves: ["objetivo", "cuando aprueba", "aprobar", "aprobado", "meta alumno", "linea de base", "40 puntos",
             "objetivo logrado", "como aprueba"],
    respuesta: "El objetivo es el <b>% de la 1ª observación (línea de base) + 40 puntos</b>, con un máximo de 100%. Por ejemplo, si arrancó con 30%, su objetivo es 70%. El alumno <b>aprueba</b> cuando una observación posterior llega a ese objetivo.",
    frecuente: true,
  },
  {
    pregunta: "¿Por qué la observación nueva viene precargada?",
    claves: ["precargada", "precargado", "viene cargada", "ya viene completa", "memoria", "observacion anterior",
             "copia la anterior", "aparece completa", "viene marcado", "viene marcada", "ya marcado", "aparece marcado"],
    respuesta: "Para ahorrarte tiempo, la observación nueva arranca con las calificaciones de la anterior: lo que el alumno ya logró, no lo \"desaprende\". Cambiá solo los ítems que mejoraron (de NL a PL, de PL a L), revisá y guardá.",
  },
  {
    pregunta: "¿Cómo corrijo una observación que ya cargué?",
    claves: ["corregir observacion", "editar observacion", "modificar observacion", "me equivoque", "error observacion",
             "cambiar observacion", "cambiar calificacion", "arreglar observacion"],
    respuesta: "En la ficha del alumno, en la tabla de <b>Observaciones</b>, tocá <b>Editar</b> al lado de <b>Ver</b>. Se abre con todo lo cargado: corregí y tocá <b>Guardar cambios</b>. El porcentaje se recalcula solo, y el cambio queda registrado con un aviso al administrador.",
  },
  {
    pregunta: "¿Qué pasa si borro la primera observación?",
    claves: ["borrar primera", "eliminar primera", "borrar observacion", "eliminar observacion", "primera observacion",
             "base", "linea de base"],
    respuesta: "La 1ª observación es la <b>línea de base</b>. Si la borrás, la siguiente pasa a ser la base y el <b>objetivo se recalcula</b>. Si el problema es un error de carga, conviene corregirla con <b>Editar</b> en lugar de borrarla.",
  },
  {
    pregunta: "¿Cada cuánto tengo que observar a cada alumno?",
    claves: ["cada cuanto", "frecuencia", "cuantas veces", "cuantas observaciones", "15 dias", "recordatorio",
             "volver a observar", "hace mucho", "seguido"],
    respuesta: "Lo ideal es observar a cada alumno <b>al menos cada 15 días</b>. Si pasan 15 días sin observarlo, te llega un aviso, y Gota lo muestra en \"Para volver a observar\".",
  },

  // ---------- Videos ----------
  {
    pregunta: "¿Cuándo y cómo subo el video inicial?",
    claves: ["video inicial", "primer video", "subir video inicial", "video de inicio", "punto de partida",
             "nivel inicial", "filmacion inicial"],
    respuesta: "Se sube <b>en la misma 1ª observación</b>: al final del formulario aparece <b>🎬 Video inicial</b>, con <b>Grabar ahora</b> (abre la cámara) o <b>Elegir de la galería</b>. Un video corto (10 a 20 segundos, máximo 50 MB) donde se vea su nivel de partida. Desde marzo 2027, <b>sin ese video la línea de base no cuenta</b>. Si no pudiste subirlo en el momento, lo subís después desde la tarjeta del video inicial en la ficha del alumno.",
    frecuente: true,
  },
  {
    pregunta: "¿Cuándo tengo que subir los videos de cierre?",
    claves: ["videos de cierre", "video de cierre", "dos videos", "2 videos", "verificacion", "subir videos",
             "video final", "cuando subo", "filmar", "filmacion"],
    respuesta: "En la <b>observación en la que el alumno alcanza su objetivo</b>: apenas el puntaje cruza el objetivo, el formulario te pide <b>2 videos cortos</b> (máximo 50 MB cada uno) donde se lo vea nadando. Se suben mientras terminás de calificar. Desde marzo 2027, <b>sin esos videos el alumno no cuenta como aprobado</b>. Los verifica el administrador.",
  },
  {
    pregunta: "¿Qué significa \"pendiente de video\"?",
    claves: ["pendiente de video", "falta video", "falta el video", "no cuenta", "no figura aprobado", "sin video",
             "guardar sin video", "objetivo logrado falta video", "amarillo"],
    respuesta: "Es una observación que necesitaba video y se guardó sin él (por ejemplo, por mala señal en la pileta). Queda registrada, pero <b>no cuenta</b>: si era la 1ª, la línea de base no vale; si alcanzaba el objetivo, el alumno no figura como aprobado. Para completarla, entrá a la ficha del alumno y subí el video desde su tarjeta. Si el administrador <b>rechaza</b> un video, la observación vuelve a quedar pendiente hasta que subas uno nuevo.",
  },
  {
    pregunta: "¿Por qué no me deja guardar la observación?",
    claves: ["no me deja guardar", "no puedo guardar", "boton guardar", "guardar gris", "guardar deshabilitado",
             "no se habilita", "no guarda"],
    respuesta: "El botón <b>Guardar</b> se habilita cuando están calificados los <b>19 ítems</b> y, si la observación lo requiere, cuando terminaron de subirse los <b>videos</b>. Abajo, al lado del porcentaje, ves qué falta (✓ listo, ⏳ subiendo, ✗ falta). Si no podés subir el video en ese momento, usá <b>Guardar sin video</b>: queda pendiente y lo completás después.",
  },
  {
    pregunta: "¿Qué hago si me rechazaron un video?",
    claves: ["rechazaron", "rechazado", "rechazo", "video rechazado", "motivo", "por que rechazaron",
             "volver a subir", "reemplazar video"],
    respuesta: "En la ficha del alumno, bajá a <b>💬 Mensajes</b>: ahí está el motivo que dejó el administrador. Corregí lo que pide y volvé a subir el video desde la misma tarjeta, con el botón <b>Reemplazar</b>.",
  },

  // ---------- Metas y seguimiento ----------
  {
    pregunta: "¿Cuántos alumnos tengo que seguir y cuántos tienen que aprobar?",
    claves: ["cuantos alumnos", "meta", "metas", "cuantos aprueban", "20 alumnos", "18 aprobados", "cantidad de alumnos",
             "objetivo del trimestre", "objetivo trimestral", "cupo"],
    respuesta: "Cada coordinador sigue <b>20 alumnos por trimestre: 10 niños y 10 adultos</b>, y la meta es que <b>al menos 18 aprueben</b>. Si el administrador define otras metas para el trimestre, la app usa esas.",
  },
  {
    pregunta: "¿Dónde veo cómo vengo en el trimestre?",
    claves: ["como vengo", "como voy", "mi avance", "estadisticas", "resumen", "ritmo", "progreso", "cuantos aprobados",
             "tablero", "rendimiento"],
    respuesta: "Arriba de <b>Mis alumnos</b> tenés el resumen: alumnos cargados, adultos, niños, con evaluación y aprobados contra la meta. Y en este mismo panel, Gota te cuenta tu ritmo: cuántos aprobados llevás según el tiempo que pasó del trimestre.",
    accion: { label: "Ir a Mis alumnos", route: "alumnos", roles: ["coordinador"] },
  },
  {
    pregunta: "¿Cómo le escribo al administrador sobre un alumno?",
    claves: ["escribir administrador", "mensaje", "mensajes", "chat", "comunicarme", "consultar administrador",
             "hablar con", "comentario", "responder"],
    respuesta: "En la ficha de cada alumno, debajo de Observaciones, está <b>💬 Mensajes</b>: escribí y tocá <b>Enviar</b>. Al administrador le llega una notificación, y cuando te responda te llega a vos.",
  },

  // ---------- La app ----------
  {
    pregunta: "¿Cómo activo las notificaciones en el celular?",
    claves: ["notificaciones", "activar avisos", "avisos", "no me llegan", "push", "campanita", "alertas",
             "permiso notificaciones", "no recibo"],
    respuesta: "Tocá el <b>círculo con tus iniciales</b>, arriba a la derecha, y después <b>🔔 Activar avisos en este celular</b>. Aceptá el permiso que te pide el celular. Hay que hacerlo una vez en cada dispositivo.",
    accion: { label: "Abrir mi cuenta", click: "#btn-acct" },
    frecuente: true,
  },
  {
    pregunta: "¿Cómo instalo la app en el celular?",
    claves: ["instalar", "instalo", "icono", "pantalla de inicio", "pantalla principal", "descargar app",
             "acceso directo", "bajar la app"],
    respuesta: "Abrí la app en <b>Chrome</b> desde el celular, tocá el menú <b>⋮</b> (arriba a la derecha) y elegí <b>Instalar aplicación</b> o <b>Agregar a la pantalla principal</b>. Te queda el ícono como una app más. En iPhone es desde Safari: <b>Compartir → Agregar a inicio</b>.",
  },
];
