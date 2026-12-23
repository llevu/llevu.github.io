
/* Nadie puede meter el panel dentro de un marco (iframe) de otra página
   para hacer que el administrador toque botones sin saberlo
   (clickjacking). GitHub Pages no deja mandar frame-ancestors. */
if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  try { window.top.location.href = location.href; } catch (e) {}
  throw new Error('Llevu: el panel no se abre dentro de otra página');
}
/* ============================================================
   Llevu · panel de administración
   Solo entra la cuenta con perfiles.es_admin = true (la marca el script
   crear_admin.py con la clave de servicio). Además la base lo exige en
   cada consulta: sin es_admin, las políticas no devuelven nada ajeno.
   ============================================================ */
const SUPABASE_URL = 'https://budyjhsqdydmrimtriox.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ1ZHlqaHNxZHlkbXJpbXRyaW94Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg2MTM2OTAsImV4cCI6MjEwNDE4OTY5MH0.LRKkQiTwexWBLYQZ1yYhU4y5fEApI2ZRzeMvi6xlcYs';
const CORREO_ADMIN = 'somossimbioticos@gmail.com';
const TILES = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_2nsz_1_2e810fa90ac9971bc0c7f6b9';
const ACTIVOS = ['buscando', 'aceptado', 'en_camino', 'a_bordo'];
const ESTADO = { buscando: ['warn', 'Buscando'], aceptado: ['azul', 'Asignado'], en_camino: ['azul', 'En camino'],
  a_bordo: ['azul', 'A bordo / en ruta'], finalizado: ['ok', 'Finalizado'], cancelado: ['bad', 'Cancelado'] };
const URG = { urgente: 'Urgente', '1h': '1 hora', '2h': '2 horas', '5h': '5 horas' };

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n || 0).toFixed(2);
const hace = iso => {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'ahora';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const gmaps = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;
function toast(t, tipo) {
  const d = document.createElement('div');
  d.className = 'toast' + (tipo === 'bad' ? ' bad' : '');
  d.textContent = t;
  $('#toasts').appendChild(d);
  setTimeout(() => d.remove(), 4500);
}
function beep() {
  if (localStorage.getItem('admin:sonido') === '0') return;
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    [[880, 0], [1175, .18], [880, .36]].forEach(([f, t]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f; o.connect(g); g.connect(c.destination);
      g.gain.setValueAtTime(.001, c.currentTime + t);
      g.gain.exponentialRampToValueAtTime(.3, c.currentTime + t + .02);
      g.gain.exponentialRampToValueAtTime(.001, c.currentTime + t + .16);
      o.start(c.currentTime + t); o.stop(c.currentTime + t + .18);
    });
  } catch (e) {}
}

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ruta-admin-sesion' }
});
const A = { sol: [], perfiles: {}, vehiculos: {}, conductores: [], presencia: [], bio: {}, tab: 'pendientes', q: '', sel: null, vistos: null, usuariosVistos: null, subs: [],
  yo: null, tickets: [], soporteOk: true, porResponder: null, caso: null, cerrarCaso: null,
  anuncios: [], anunciosOk: true, version: null, versionOk: true };
/* Ventanas de tiempo para decir "conectado": la app manda un latido cada
   45 s (web) o cada 15-60 s (servicio del APK). */
const CONECTADO_MS = 3 * 60000, EN_LINEA_MS = 10 * 60000, NUEVOS_DIAS = 7;

/* ---------- acceso ---------- */
async function esAdmin(user) {
  if (!user || (user.email || '').toLowerCase() !== CORREO_ADMIN) return false;
  const { data } = await sb.from('perfiles').select('es_admin').eq('id', user.id).maybeSingle();
  return !!(data && data.es_admin);
}
$('#f-login').onsubmit = async e => {
  e.preventDefault();
  const correo = $('#a-correo').value.trim().toLowerCase();
  const clave = $('#a-clave').value;
  const err = $('#a-err'); err.textContent = '';
  if (correo !== CORREO_ADMIN) { err.textContent = 'Esta cuenta no tiene acceso al panel.'; return; }
  if (clave.length < 20) { err.textContent = 'La contraseña del administrador tiene al menos 20 caracteres.'; return; }
  const b = $('#a-entrar'); b.disabled = true; b.textContent = 'Entrando...';
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email: correo, password: clave });
    if (error) { err.textContent = /invalid/i.test(error.message) ? 'Correo o contraseña incorrectos.' : error.message; return; }
    if (!await esAdmin(data.user)) { await sb.auth.signOut(); err.textContent = 'Esta cuenta no tiene permisos de administrador.'; return; }
    $('#a-clave').value = '';
    entrar(data.user);
  } finally { b.disabled = false; b.textContent = 'Entrar'; }
};
$('#b-salir').onclick = async () => {
  A.subs.forEach(f => f()); A.subs = [];
  await sb.auth.signOut();
  location.reload();
};
$('#b-reparto').onclick = alternarReparto;
$('#b-autoact').onclick = alternarAutoActivar;
$('#b-desbloq').onclick = async () => {
  const correo = (prompt('Correo de la cuenta que quedó bloqueada por PIN equivocado:') || '').trim().toLowerCase();
  if (!correo) return;
  const { error } = await sb.rpc('desbloquear_login', { p_correo: correo });
  if (error) return toast(error.message, 'bad');
  toast('Listo: ' + correo + ' ya puede volver a ingresar');
};
$('#b-sonido').onclick = () => {
  const on = localStorage.getItem('admin:sonido') !== '0';
  localStorage.setItem('admin:sonido', on ? '0' : '1');
  $('#b-sonido').textContent = 'Sonido: ' + (on ? 'no' : 'sí');
  if (!on) beep();
};

/* ---------- datos ---------- */
async function cargarTodo() {
  const desde = new Date(); desde.setHours(0, 0, 0, 0);
  const [s1, s2, p, v, c, b, pr] = await Promise.all([
    sb.from('solicitudes_detalle').select('*').in('estado', ACTIVOS).order('creado_en', { ascending: false }).limit(500),
    sb.from('solicitudes_detalle').select('*').in('estado', ['finalizado', 'cancelado']).gte('creado_en', desde.toISOString()).order('creado_en', { ascending: false }).limit(500),
    sb.from('perfiles').select('*').order('creado_en', { ascending: false }).limit(2000),
    sb.from('vehiculos').select('*'),
    sb.from('conductores_estado').select('*'),
    sb.from('biometria').select('usuario_id,foto_path,cedula_path,ultima_verificacion_path,ultima_distancia,actualizado_en'),
    sb.from('presencia').select('*')
  ]);
  const err = [s1, s2, p, v, c, b].find(r => r.error);
  if (err) throw err.error;
  /* presencia es de la migración v3: si aún no se corrió, el panel sigue */
  A.presencia = pr.error ? [] : pr.data;
  const nuevas = s1.data.filter(s => s.estado === 'buscando' && A.vistos && !A.vistos.has(s.id));
  A.vistos = new Set(s1.data.map(s => s.id));
  A.sol = [...s1.data, ...s2.data];
  A.perfiles = Object.fromEntries(p.data.map(x => [x.id, x]));
  A.vehiculos = {};
  v.data.forEach(x => { (A.vehiculos[x.conductor_id] = A.vehiculos[x.conductor_id] || []).push(x); });
  A.conductores = c.data;
  A.bio = Object.fromEntries(b.data.map(x => [x.usuario_id, x]));
  /* Aviso cuando se registra alguien nuevo, para escribirle por WhatsApp */
  const registrados = p.data.filter(x => A.usuariosVistos && !A.usuariosVistos.has(x.id));
  A.usuariosVistos = new Set(p.data.map(x => x.id));
  if (registrados.length) {
    beep();
    registrados.forEach(x => toast(`Nuevo ${x.rol === 'conductor' ? 'conductor' : 'pasajero'}: ${x.nombre || x.correo || '—'} ${x.celular ? '· ' + x.celular : ''}`));
  }
  if (nuevas.length) {
    beep();
    nuevas.forEach(s => toast(`Nueva solicitud: ${['camioneta', 'camion'].includes(s.vehiculo) ? 'trasteo' : s.tipo === 'paquete' ? 'envío' : 'viaje'} de ${s.pasajero_nombre || '—'} · ${money(s.precio_ofrecido)}`));
  }
  await Promise.all([cargarSoporte(), cargarAnuncios(), cargarVersion(), cargarPines(), cargarAjustes()]);
  pintar();
}

/* Soporte, anuncios y versión son aparte: si una tabla aún no existe
   (migración sin correr) el resto del panel sigue funcionando. */
async function cargarSoporte() {
  const { data, error } = await sb.from('soporte_bandeja').select('*').order('actualizado_en', { ascending: false }).limit(300);
  A.soporteOk = !error;
  if (error) return;
  A.tickets = data;
  /* Aviso con sonido cuando un usuario escribe algo nuevo */
  const pend = data.filter(t => +t.sin_leer_agente > 0 && t.id !== A.caso);
  const claves = new Set(pend.map(t => t.id + ':' + t.sin_leer_agente));
  if (A.porResponder) {
    const nuevos = pend.filter(t => !A.porResponder.has(t.id + ':' + t.sin_leer_agente));
    if (nuevos.length) { beep(); nuevos.forEach(t => toast(`Soporte · ${t.usuario_nombre || 'Usuario'}: ${t.ultimo_texto || t.asunto}`)); }
  }
  A.porResponder = claves;
}
/* PIN de los viajes en curso: si el pasajero no lo encuentra, soporte se lo da */
async function cargarPines() {
  const ids = A.sol.filter(s => s.tipo === 'viaje' && ['buscando', 'aceptado', 'en_camino'].includes(s.estado)).map(s => s.id);
  if (!ids.length) { A.pines = {}; return; }
  const { data, error } = await sb.from('pines_viaje').select('solicitud_id,pin').in('solicitud_id', ids);
  A.pines = error ? {} : Object.fromEntries(data.map(x => [x.solicitud_id, x.pin]));
}
async function cargarAnuncios() {
  const { data, error } = await sb.from('anuncios').select('*').order('creado_en', { ascending: false }).limit(100);
  A.anunciosOk = !error;
  A.anuncios = error ? [] : data;
}
/* Reparto de solicitudes: para todos los conductores, o solo para el
   despachador (ingeniero.andres.santana@gmail.com), que puede enviar
   cada una a todos desde su app. Tabla ajustes, migracion_v7.sql. */
async function cargarAjustes() {
  const { data, error } = await sb.from('ajustes').select('*').eq('id', 1).maybeSingle();
  A.ajustes = error ? null : data;
  const b = $('#b-reparto');
  if (!A.ajustes) {
    b.textContent = 'Solicitudes: (falta migración v7)'; b.disabled = true;
    $('#b-autoact').textContent = 'Pasajeros: (falta migración v7)'; $('#b-autoact').disabled = true;
    return;
  }
  b.disabled = false;
  b.textContent = A.ajustes.solicitudes_para_todos ? 'Solicitudes: todos los conductores' : 'Solicitudes: solo despachador';
  b.classList.toggle('primary', !!A.ajustes.solicitudes_para_todos);
  const ba = $('#b-autoact');
  const auto = A.ajustes.activar_pasajeros;
  ba.disabled = auto === undefined;
  ba.textContent = auto === undefined ? 'Pasajeros: (falta migración v7)' : auto ? 'Pasajeros: activación automática' : 'Pasajeros: los activo yo';
  ba.classList.toggle('primary', !!auto);
}
/* Activación de pasajeros: a mano (cada cuenta la revisa el admin) o
   automática apenas registran su rostro. Los conductores siempre los
   habilita el admin, igual que sus vehículos. */
async function alternarAutoActivar() {
  if (!A.ajustes || A.ajustes.activar_pasajeros === undefined) return;
  const nuevo = !A.ajustes.activar_pasajeros;
  if (!confirm(nuevo
    ? '¿Activar solos a los pasajeros nuevos apenas registren la foto de su rostro? (Los conductores los sigues habilitando tú.)'
    : '¿Volver a activar a mano a cada pasajero nuevo?')) return;
  const { error } = await sb.from('ajustes').update({ activar_pasajeros: nuevo, actualizado_en: new Date().toISOString() }).eq('id', 1);
  if (error) return toast(error.message, 'bad');
  toast(nuevo ? 'Los pasajeros nuevos quedan activos solos al registrar su rostro' : 'Ahora activas tú a cada pasajero');
  cargarAjustes();
}
async function alternarReparto() {
  if (!A.ajustes) return;
  const nuevo = !A.ajustes.solicitudes_para_todos;
  if (!confirm(nuevo ? '¿Mostrar las solicitudes nuevas a TODOS los conductores?'
                     : '¿Mostrar las solicitudes solo al despachador (ingeniero.andres.santana@gmail.com)?')) return;
  const { error } = await sb.from('ajustes').update({ solicitudes_para_todos: nuevo, actualizado_en: new Date().toISOString() }).eq('id', 1);
  if (error) return toast(error.message, 'bad');
  toast(nuevo ? 'Ahora todos los conductores reciben las solicitudes' : 'Ahora solo el despachador recibe las solicitudes');
  cargarAjustes();
}
async function cargarVersion() {
  const { data, error } = await sb.from('app_version').select('*').eq('id', 1).maybeSingle();
  A.versionOk = !error;
  A.version = error ? null : data;
}
let tCarga = null;
const recargar = () => { clearTimeout(tCarga); tCarga = setTimeout(() => cargarTodo().catch(e => toast(e.message, 'bad')), 400); };

function entrar(user) {
  $('#login').classList.add('hidden');
  $('#panel').classList.remove('hidden');
  $('#quien').textContent = user.email;
  A.yo = user.id;
  $('#b-sonido').textContent = 'Sonido: ' + (localStorage.getItem('admin:sonido') === '0' ? 'no' : 'sí');
  iniciarMapa();
  cargarTodo().catch(e => toast(e.message, 'bad'));
  const ch = sb.channel('admin-todo')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'solicitudes' }, recargar)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'conductores_estado' }, recargar)
    /* presencia ya no avisa en vivo (era lo que más trabajo le daba a la
       base): se ve con la recarga de cada 20 s de abajo */
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'perfiles' }, recargar)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'soporte_tickets' }, recargar)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'soporte_mensajes' }, recargar)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'anuncios' }, recargar)
    .subscribe(st => { $('#vivo').style.opacity = st === 'SUBSCRIBED' ? 1 : .4; });
  const t = setInterval(recargar, 20000);
  const t2 = setInterval(pintarLista, 30000);   // refresca los "hace X min" y los plazos
  A.subs.push(() => sb.removeChannel(ch), () => clearInterval(t), () => clearInterval(t2));
}

/* ---------- vista ---------- */
const enLinea = c => c.en_linea && (Date.now() - new Date(c.actualizado_en)) < EN_LINEA_MS;
const conectado = x => x && (Date.now() - new Date(x.visto_en)) < CONECTADO_MS;
const enUso = x => conectado(x) && x.app_abierta;
const presDe = id => A.presencia.find(x => x.usuario_id === id);
const esNuevo = p => p.creado_en && (Date.now() - new Date(p.creado_en)) < NUEVOS_DIAS * 86400000;
const durTxt = ms => { const t = Math.abs(ms), h = Math.floor(t / 3600000), m = Math.floor(t % 3600000 / 60000); return h ? `${h} h ${m} min` : `${m} min`; };
const plazo = s => {
  if (s.tipo !== 'paquete' || esTrasteo(s) || !s.aceptado_en || !['aceptado', 'en_camino', 'a_bordo'].includes(s.estado)) return '';
  const ms = new Date(s.entrega_limite || (new Date(s.aceptado_en).getTime() + 3600000)) - Date.now();
  return ms < 0 ? `<span class="badge bad">Atrasado ${durTxt(ms)}</span>` : `<span class="badge ${ms <= 15 * 60000 ? 'warn' : ''}">Entregar en ${durTxt(ms)}</span>`;
};
/* WhatsApp: el celular se guarda como 09XXXXXXXX; wa.me lo quiere con el
   código de Ecuador y sin el 0 (5939XXXXXXXX). */
function waLink(p, texto) {
  let n = String(p.celular || '').replace(/\D/g, '');
  if (!n) return '';
  if (n.startsWith('0')) n = '593' + n.slice(1);
  else if (n.length === 9) n = '593' + n;
  const msg = texto || `Hola ${(p.nombre || '').split(' ')[0]}, te saludamos de Llevu. `;
  return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`;
}
function mensajeBienvenida(p) {
  const nombre = (p.nombre || '').split(' ')[0] || '';
  const falta = 'Para activar tu cuenta solo falta que te tomes la foto del rostro desde la app (Perfil → Identidad).';
  if (p.rol === 'conductor') return `Hola ${nombre}, te saludamos de Llevu. Vimos que te registraste como conductor. ` +
    (!p.rostro_registrado ? falta : p.cuenta_activa ? 'Tu cuenta ya está activa; estamos revisando tu vehículo para habilitarte.' : 'Ya tenemos la foto de tu rostro; estamos revisando tus datos y tu vehículo para activarte.');
  return `Hola ${nombre}, te saludamos de Llevu. Gracias por registrarte. ` +
    (!p.rostro_registrado ? falta : p.cuenta_activa ? 'Tu cuenta ya está activa, ya puedes pedir viajes y envíos.' : 'Ya tenemos la foto de tu rostro; en breve activamos tu cuenta.');
}
/* Cuentas que esperan que el admin las active: primero las que ya tienen
   su foto del rostro (listas para revisar), después las que aún no. */
const porActivar = () => Object.values(A.perfiles).filter(p => !p.cuenta_activa)
  .sort((a, b) => (b.rostro_registrado - a.rostro_registrado) || (new Date(b.creado_en) - new Date(a.creado_en)));
const TIPO_VEH = { carro: 'Carro', moto: 'Moto', camioneta: 'Camioneta', camion: 'Camión' };
const vehTxt = v => `${TIPO_VEH[v.tipo] || 'Carro'} ${v.placa || ''} ${[v.marca, v.modelo, v.color].filter(Boolean).join(' ')}`.trim();
/* El trasteo se guarda como tipo 'paquete' con vehículo camioneta o camión */
const esTrasteo = s => ['camioneta', 'camion'].includes(s.vehiculo);
const paradasDe = s => (Array.isArray(s.paradas) ? s.paradas : []).filter(q => q && q.lat != null);
const tkAbierto = t => t.estado === 'abierto' || t.estado === 'en_proceso';
const porAtender = () => A.tickets.filter(t => +t.sin_leer_agente > 0 || t.estado === 'abierto');
const vigente = a => a.activo && new Date(a.desde) <= Date.now() && (!a.hasta || new Date(a.hasta) > Date.now());
function listaTab(t) {
  const hoy = new Date().toDateString();
  if (t === 'soporte') return [...A.tickets].sort((a, b) =>
    ((+b.sin_leer_agente > 0) - (+a.sin_leer_agente > 0)) || (tkAbierto(b) - tkAbierto(a)) || (new Date(b.actualizado_en) - new Date(a.actualizado_en)));
  if (t === 'anuncios') return A.anuncios;
  if (t === 'app') return [];
  if (t === 'pendientes') return A.sol.filter(s => s.estado === 'buscando');
  if (t === 'curso') return A.sol.filter(s => ['aceptado', 'en_camino', 'a_bordo'].includes(s.estado));
  if (t === 'hoy') return A.sol.filter(s => ['finalizado', 'cancelado'].includes(s.estado) && new Date(s.creado_en).toDateString() === hoy);
  if (t === 'usuarios') return Object.values(A.perfiles);
  if (t === 'nuevos') return Object.values(A.perfiles).filter(esNuevo);
  if (t === 'activar') return porActivar();
  if (t === 'conectados') {
    /* conductores en línea primero, después quien tiene la app abierta y al final el resto conectado */
    const ids = new Set([...A.conductores.filter(enLinea).map(c => c.conductor_id), ...A.presencia.filter(conectado).map(x => x.usuario_id)]);
    const peso = p => (A.conductores.some(c => c.conductor_id === p.id && enLinea(c)) ? 0 : enUso(presDe(p.id)) ? 1 : 2);
    return [...ids].map(id => A.perfiles[id]).filter(Boolean).sort((a, b) => peso(a) - peso(b));
  }
  return Object.values(A.perfiles).filter(p => p.rol === 'conductor' || A.vehiculos[p.id]);
}
function coincide(x) {
  const q = A.q.trim().toLowerCase();
  if (!q) return true;
  const p = A.perfiles;
  if (x.asunto !== undefined) return [x.asunto, x.usuario_nombre, x.usuario_correo, x.usuario_tel, x.ultimo_texto]
    .some(c => String(c || '').toLowerCase().includes(q));
  if (x.titulo !== undefined) return [x.titulo, x.texto].some(c => String(c || '').toLowerCase().includes(q));
  const campos = x.tipo
    ? [x.pasajero_nombre, x.conductor_nombre, x.placa, x.origen_texto, x.destino_texto, x.destinatario, (p[x.pasajero_id] || {}).celular, (p[x.conductor_id] || {}).celular]
    : [x.nombre, x.correo, x.celular, x.cedula, ...(A.vehiculos[x.id] || []).map(v => v.placa)];
  return campos.some(c => String(c || '').toLowerCase().includes(q));
}
function pintar() {
  const hoy = listaTab('hoy');
  const fin = hoy.filter(s => s.estado === 'finalizado');
  const conPas = A.presencia.filter(x => conectado(x) && x.modo !== 'conductor');
  const kpis = [
    ['Conductores en línea', A.conductores.filter(enLinea).length, 'vivo-k', 'conectados'],
    ['Pasajeros conectados', conPas.length, 'vivo-k', 'conectados'],
    ['En uso de la app ahora', A.presencia.filter(enUso).length, 'vivo-k', 'conectados'],
    ['Casos de soporte por atender', porAtender().length, porAtender().length ? 'alerta' : '', 'soporte'],
    ['Cuentas por activar', porActivar().filter(p => p.rostro_registrado).length, porActivar().some(p => p.rostro_registrado) ? 'alerta' : '', 'activar'],
    ['Usuarios nuevos (7 días)', listaTab('nuevos').length, listaTab('nuevos').length ? 'alerta' : '', 'nuevos'],
    ['Pendientes', listaTab('pendientes').length, listaTab('pendientes').length > 0 ? 'alerta' : '', 'pendientes'],
    ['En curso', listaTab('curso').length, '', 'curso'],
    ['Finalizados hoy', fin.length, '', 'hoy'],
    ['Cancelados hoy', hoy.length - fin.length, '', 'hoy'],
    ['Movido hoy', money(fin.reduce((a, s) => a + (+s.precio_final || +s.precio_ofrecido || 0), 0)), '', 'hoy'],
    ['Usuarios registrados', Object.keys(A.perfiles).length, '', 'usuarios']
  ];
  $('#kpis').innerHTML = kpis.map(([l, n, cls, t]) => `<div class="kpi clic ${cls}" data-ir="${t}"><div class="n num">${n}</div><div class="l">${l}</div></div>`).join('');
  ['pendientes', 'curso', 'hoy', 'conectados', 'activar', 'nuevos', 'usuarios', 'conductores'].forEach(t => { $('#c-' + t).textContent = listaTab(t).length; });
  $('#c-soporte').textContent = porAtender().length;
  $('#c-anuncios').textContent = A.anuncios.filter(vigente).length;
  pintarLista();
  pintarMapa();
}

function filaSolicitud(s) {
  const p = A.perfiles[s.pasajero_id] || {}, c = A.perfiles[s.conductor_id] || {};
  const est = ESTADO[s.estado] || ['', s.estado];
  const tr = esTrasteo(s), env = s.tipo === 'paquete' && !tr;
  return `<div class="fila ${A.sel === s.id ? 'sel' : ''}" data-s="${esc(s.id)}">
    <div class="ico ${esc(s.tipo)}">${tr ? 'TRA' : env ? 'ENV' : 'VIA'}</div>
    <div style="min-width:0">
      <div class="t">${tr ? `Trasteo en ${TIPO_VEH[s.vehiculo].toLowerCase()}${s.ayudantes ? ` · ${s.ayudantes} ayudante(s)` : ''}` : env ? (s.vehiculo === 'moto' ? 'Envío en moto' : 'Envío') : 'Viaje'} · ${esc(s.pasajero_nombre || '—')} <span class="dim">${esc(p.celular || '')}</span></div>
      <div class="ruta-txt"><b>Desde:</b> <a href="${gmaps(s.origen_lat, s.origen_lng)}" target="_blank" rel="noopener">${esc(s.origen_texto || 'Ver en mapa')}</a></div>
      ${paradasDe(s).map((q, i) => `<div class="ruta-txt"><b>Destino ${i + 1}:</b> <a href="${gmaps(q.lat, q.lng)}" target="_blank" rel="noopener">${esc(q.texto || 'Ver en mapa')}</a></div>`).join('')}
      <div class="ruta-txt"><b>${paradasDe(s).length ? 'Destino final' : 'Hasta'}:</b> <a href="${gmaps(s.destino_lat, s.destino_lng)}" target="_blank" rel="noopener">${esc(s.destino_texto || 'Ver en mapa')}</a>
        ${env && s.destinatario ? ` · recibe ${esc(s.destinatario)} ${esc(s.destinatario_tel || '')}` : ''}</div>
      <div class="meta">
        <span class="badge ${est[0]}">${est[1]}</span>
        ${tr ? '' : env ? `<span class="badge">${esc(URG[s.urgencia] || 'Urgente')}</span>` : `<span class="badge">${s.pasajeros || 1} pasajero(s)</span>`}
        ${s.liberada ? '<span class="badge azul">Enviada a todos</span>' : ''}
        ${s.conductor_id ? `<span class="badge azul">${esc(s.conductor_nombre || '')} ${esc(c.celular || '')} ${s.placa ? '· ' + esc(s.placa) : ''}</span>` : ''}
        ${plazo(s)}
        ${A.pines && A.pines[s.id] ? `<span class="badge" title="PIN que el pasajero le da al conductor">PIN ${esc(A.pines[s.id])}</span>` : ''}
        <span class="badge">${hace(s.creado_en)}</span>
        ${(env || tr) && s.descripcion ? `<span class="badge">${esc(s.descripcion)}</span>` : ''}
        ${s.notas ? `<span class="badge">Nota: ${esc(s.notas)}</span>` : ''}
        ${s.motivo_cancelacion ? `<span class="badge bad">${esc(s.motivo_cancelacion)}</span>` : ''}
      </div>
    </div>
    <div>
      <div class="precio">${money(s.precio_final || s.precio_ofrecido)}</div>
      ${ACTIVOS.includes(s.estado) ? `<div class="acc"><button class="btn sm danger" data-cancelar="${esc(s.id)}">Cancelar</button></div>` : ''}
    </div>
  </div>`;
}
function filaUsuario(p) {
  const vs = A.vehiculos[p.id] || [];
  const b = A.bio[p.id];
  const cond = A.conductores.find(c => c.conductor_id === p.id);
  const pres = presDe(p.id);
  const ubic = (cond && enLinea(cond) && cond.lat != null) ? cond : (pres && pres.lat != null ? pres : null);
  const verHoy = p.verificado_en && new Date(p.verificado_en).toDateString() === new Date().toDateString();
  return `<div class="fila" data-u="${esc(p.id)}">
    <div class="ico viaje" style="background:${p.rol === 'conductor' ? '#00875A' : 'var(--azul)'}">${esc((p.nombre || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase())}</div>
    <div style="min-width:0">
      <div class="t">${esc(p.nombre)} <span class="dim">${p.rol === 'conductor' ? 'Conductor' : 'Pasajero'}${p.es_admin ? ' · Admin' : ''}</span></div>
      <div class="ruta-txt">${esc(p.correo || '')} · ${esc(p.celular || 'sin celular')} · CI ${esc(p.cedula || '—')}</div>
      <div class="meta">
        <span class="badge ${p.rostro_registrado ? 'ok' : 'warn'}">${p.rostro_registrado ? 'Rostro registrado' : 'Sin foto del rostro'}</span>
        <span class="badge ${p.cuenta_activa ? 'ok' : 'warn'}">${p.cuenta_activa ? 'Cuenta activa' : 'Cuenta por activar'}</span>
        <span class="badge ${verHoy ? 'ok' : ''}">${verHoy ? 'Verificado hoy' : 'Sin verificar hoy'}</span>
        <span class="badge">${p.viajes_totales || 0} servicios · ${p.calificacion || '5.0'}★</span>
        ${cond ? `<span class="badge ${enLinea(cond) ? 'ok' : ''}">${enLinea(cond) ? 'En línea' : 'Fuera de línea'} · ${hace(cond.actualizado_en)}</span>` : ''}
        ${pres ? `<span class="badge ${enUso(pres) ? 'ok' : conectado(pres) ? 'azul' : ''}"><span class="punto ${conectado(pres) ? 'on' : ''}"></span>${enUso(pres) ? 'Usando la app' : conectado(pres) ? 'Conectado (app en segundo plano)' : 'Visto ' + hace(pres.visto_en)} · ${pres.modo === 'conductor' ? 'modo conductor' : 'modo pasajero'}${pres.plataforma ? ' · ' + esc(pres.plataforma) : ''}</span>` : '<span class="badge">Sin conexión reciente</span>'}
        ${esNuevo(p) ? `<span class="badge warn">Nuevo · ${hace(p.creado_en)}</span>` : ''}
        ${p.terminos_version ? `<span class="badge">Términos ${esc(p.terminos_version)}</span>` : '<span class="badge warn">Sin aceptar términos</span>'}
      </div>
      <div class="meta" style="margin-top:8px;gap:14px">
        <label class="swrow"><button class="sw ${p.cuenta_activa ? 'on' : ''}" data-activa="${esc(p.id)}" aria-label="Cuenta activa"><i></i></button>Cuenta activa</label>
        ${p.rol === 'conductor' || vs.length ? `<label class="swrow"><button class="sw ${p.conductor_habilitado ? 'on' : ''}" data-hab="${esc(p.id)}" aria-label="Conductor habilitado"><i></i></button>Conductor habilitado</label>` : ''}
        ${vs.map(v => `<label class="swrow"><button class="sw ${v.aprobado ? 'on' : ''}" data-veh="${esc(v.id)}" aria-label="Vehículo aprobado"><i></i></button>${esc(vehTxt(v))}</label>`).join('')}
      </div>
    </div>
    <div class="acc" style="flex-direction:column;align-items:flex-end">
      ${p.celular ? `<a class="btn sm wa" href="${esc(waLink(p, esNuevo(p) ? mensajeBienvenida(p) : ''))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
      ${p.correo ? `<a class="btn sm" href="mailto:${esc(p.correo)}?subject=${encodeURIComponent('Tu cuenta en Llevu')}">Correo</a>` : ''}
      ${ubic ? `<button class="btn sm" data-ubicar="${esc(p.id)}">Ver en mapa</button>` : ''}
      ${b ? `<button class="btn sm" data-fotos="${esc(p.id)}">Ver fotos</button>` : '<span class="dim">Sin fotos</span>'}
    </div>
  </div>`;
}
function pintarLista() {
  if (A.tab === 'soporte') return pintarSoporte();
  if (A.tab === 'anuncios') return pintarAnuncios();
  if (A.tab === 'app') return pintarVersion();
  const l = listaTab(A.tab).filter(coincide);
  const esSol = ['pendientes', 'curso', 'hoy'].includes(A.tab);
  if (!l.length) { $('#lista').innerHTML = `<div class="vacio">${A.q ? 'Nada coincide con la búsqueda.' : 'No hay nada aquí por ahora.'}</div>`; return; }
  if (A.tab === 'conectados') {
    const cond = l.filter(p => A.conductores.some(c => c.conductor_id === p.id && enLinea(c)));
    const resto = l.filter(p => !cond.includes(p));
    const pas = resto.filter(p => (presDe(p.id) || {}).modo !== 'conductor');
    const otros = resto.filter(p => !pas.includes(p));
    $('#lista').innerHTML =
      (cond.length ? `<div class="sec-t">Conductores en línea (${cond.length})</div>` + cond.map(filaUsuario).join('') : '') +
      (pas.length ? `<div class="sec-t">Pasajeros conectados (${pas.length})</div>` + pas.map(filaUsuario).join('') : '') +
      (otros.length ? `<div class="sec-t">Conductores con la app abierta, fuera de línea (${otros.length})</div>` + otros.map(filaUsuario).join('') : '');
    return;
  }
  $('#lista').innerHTML = l.map(esSol ? filaSolicitud : filaUsuario).join('');
}
$('#kpis').onclick = e => {
  const k = e.target.closest('[data-ir]'); if (!k) return;
  const b = $(`#tabs button[data-t="${k.dataset.ir}"]`); if (b) b.click();
};

$('#tabs').onclick = e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  A.tab = b.dataset.t; A.sel = null;
  $$('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  pintarLista(); pintarMapa();
};
$('#q').oninput = e => { A.q = e.target.value; pintarLista(); };
$('#lista').onclick = async e => {
  const t = e.target;
  const can = t.closest('[data-cancelar]');
  if (can) {
    const s = A.sol.find(x => x.id === can.dataset.cancelar);
    const motivo = prompt(`Cancelar el ${['camioneta', 'camion'].includes(s.vehiculo) ? 'trasteo' : s.tipo === 'paquete' ? 'envío' : 'viaje'} de ${s.pasajero_nombre}.\nEscribe el motivo (lo verán el pasajero y el conductor):`, 'Cancelado por administración');
    if (!motivo) return;
    const { error } = await sb.from('solicitudes').update({ estado: 'cancelado', motivo_cancelacion: motivo.slice(0, 200) }).eq('id', s.id);
    if (error) return toast(error.message, 'bad');
    toast('Solicitud cancelada'); return recargar();
  }
  const sw = t.closest('.sw');
  if (sw && !sw.dataset.anActivo) {
    const on = !sw.classList.contains('on');
    let r;
    if (sw.dataset.activa) r = await sb.from('perfiles').update({ cuenta_activa: on }).eq('id', sw.dataset.activa).select('cuenta_activa').single();
    if (sw.dataset.hab) r = await sb.from('perfiles').update({ conductor_habilitado: on }).eq('id', sw.dataset.hab).select('conductor_habilitado').single();
    if (sw.dataset.veh) r = await sb.from('vehiculos').update({ aprobado: on, activo: true }).eq('id', sw.dataset.veh).select('aprobado').single();
    if (r && r.error) return toast(r.error.message, 'bad');
    const guardado = r && r.data && Object.values(r.data)[0];
    if (guardado !== on) return toast('La base no aceptó el cambio (¿aplicaste migracion_v2.sql?)', 'bad');
    toast('Guardado'); return recargar();
  }
  const tk = t.closest('[data-tk]');
  if (tk && !t.closest('a')) return abrirCaso(tk.dataset.tk);
  if (t.closest('#an-nuevo')) return editarAnuncio(null);
  const ae = t.closest('[data-an-editar]');
  if (ae) return editarAnuncio(A.anuncios.find(a => a.id === ae.dataset.anEditar));
  const ab = t.closest('[data-an-borrar]');
  if (ab) {
    const a = A.anuncios.find(x => x.id === ab.dataset.anBorrar);
    if (!a || !confirm(`¿Borrar el anuncio "${a.titulo}"? Ya no se mostrará a nadie.`)) return;
    const { error } = await sb.from('anuncios').delete().eq('id', a.id);
    if (error) return toast(error.message, 'bad');
    toast('Anuncio borrado'); return recargar();
  }
  const aa = t.closest('[data-an-activo]');
  if (aa) {
    const a = A.anuncios.find(x => x.id === aa.dataset.anActivo);
    const { error } = await sb.from('anuncios').update({ activo: !a.activo }).eq('id', a.id);
    if (error) return toast(error.message, 'bad');
    toast(a.activo ? 'Anuncio pausado' : 'Anuncio activado'); return recargar();
  }
  if (t.closest('#ver-editar')) return editarVersion();
  const f = t.closest('[data-fotos]');
  if (f) return verFotos(f.dataset.fotos);
  const u = t.closest('[data-ubicar]');
  if (u) {
    const id = u.dataset.ubicar, c = A.conductores.find(x => x.conductor_id === id && enLinea(x)), pr = presDe(id);
    const q = (c && c.lat != null) ? c : pr;
    if (q && mapa) { mapa.setView([q.lat, q.lng], 16); const m = A.marcas[id]; if (m) m.openTooltip(); }
    return;
  }
  const fila = t.closest('[data-s]');
  if (fila && !t.closest('a')) { A.sel = fila.dataset.s; pintarLista(); pintarMapa(true); }
};

async function verFotos(uid) {
  const b = A.bio[uid], p = A.perfiles[uid];
  const rutas = [[b.foto_path, 'Rostro del registro'], [b.cedula_path, 'Cédula (frontal)'], [b.ultima_verificacion_path, 'Última verificación']].filter(r => r[0]);
  const { data, error } = await sb.storage.from('identidad').createSignedUrls(rutas.map(r => r[0]), 300);
  if (error) return toast(error.message, 'bad');
  const m = $('#modal');
  m.innerHTML = `<div class="box">
    <div style="display:flex;align-items:center;gap:10px"><h2 class="grow">${esc(p.nombre)}</h2><button class="btn sm" id="m-x">Cerrar</button></div>
    <div class="dim">CI ${esc(p.cedula || '—')} · ${esc(p.correo || '')} · última comparación: ${b.ultima_distancia != null ? (+b.ultima_distancia).toFixed(3) + ' (0 = idéntico, más de 0.55 = no coincide)' : '—'}</div>
    <div class="fotos">${data.map((d, i) => `<figure><img src="${esc(d.signedUrl)}" alt="${esc(rutas[i][1])}"><figcaption>${esc(rutas[i][1])}</figcaption></figure>`).join('')}</div>
  </div>`;
  abrirModal();
}

/* ---------- ventana (modal) ---------- */
function abrirModal() {
  const m = $('#modal');
  m.classList.remove('hidden');
  m.onclick = e => { if (e.target === m || e.target.id === 'm-x') cerrarModal(); };
}
function cerrarModal() {
  if (A.cerrarCaso) { A.cerrarCaso(); A.cerrarCaso = null; }
  const m = $('#modal');
  m.classList.add('hidden'); m.innerHTML = '';
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) cerrarModal(); });

/* ============================================================
   Soporte: casos que abren pasajeros y conductores desde la app
   ("Ayuda y soporte"). El admin responde aquí y el usuario lo ve en
   el chat del caso, con aviso en el teléfono.
   ============================================================ */
const CATS = { viaje: 'Viaje o envío', pago: 'Cobros y precios', cuenta: 'Cuenta', vehiculo: 'Vehículo', seguridad: 'Seguridad', otro: 'Otro' };
const ESTADOS_TK = { abierto: ['warn', 'Abierto'], en_proceso: ['azul', 'En proceso'], resuelto: ['ok', 'Resuelto'], cerrado: ['', 'Cerrado'] };
const RAPIDAS = [
  'Hola, ya estoy revisando tu caso. Te escribo en unos minutos.',
  '¿Me confirmas la fecha, la hora y el destino del servicio?',
  '¿Me confirmas la placa del vehículo?',
  'Tu cuenta ya quedó activa. ¡Gracias por tu paciencia!',
  'Listo, quedó resuelto. ¡Gracias por avisarnos!'
];
const horaDe = iso => new Date(iso).toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function filaTicket(t) {
  const est = ESTADOS_TK[t.estado] || ESTADOS_TK.abierto;
  const sin = +t.sin_leer_agente || 0;
  return `<div class="fila" data-tk="${esc(t.id)}" style="cursor:pointer">
    <div class="ico sop">${esc((CATS[t.categoria] || 'Otro').slice(0, 3).toUpperCase())}</div>
    <div style="min-width:0">
      <div class="t">${esc(t.asunto)}</div>
      <div class="ruta-txt"><b>${esc(t.usuario_nombre || '—')}</b> · ${t.rol === 'conductor' ? 'Conductor' : 'Pasajero'}${t.usuario_tel ? ' · ' + esc(t.usuario_tel) : ''}${t.usuario_correo ? ' · ' + esc(t.usuario_correo) : ''}</div>
      <div class="ruta-txt" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.ultimo_texto || 'Sin mensajes')}</div>
      <div class="meta"><span class="badge ${est[0]}">${est[1]}</span><span class="badge">${esc(CATS[t.categoria] || 'Otro')}</span><span class="badge">${hace(t.actualizado_en)}</span></div>
    </div>
    <div style="text-align:right">${sin ? `<span class="sin" title="Mensajes sin leer">${sin}</span>` : ''}
      <div class="acc"><button class="btn sm ${sin || t.estado === 'abierto' ? 'primary' : ''}">Responder</button></div></div>
  </div>`;
}
function pintarSoporte() {
  if (!A.soporteOk) { $('#lista').innerHTML = '<div class="vacio">No se pudo leer la bandeja de soporte. Revisa que la cuenta admin tenga es_soporte = true.</div>'; return; }
  const l = listaTab('soporte').filter(coincide);
  if (!l.length) { $('#lista').innerHTML = `<div class="vacio">${A.q ? 'Nada coincide con la búsqueda.' : 'No hay casos de soporte todavía.'}</div>`; return; }
  const pend = l.filter(t => +t.sin_leer_agente > 0);
  const abiertos = l.filter(t => !pend.includes(t) && tkAbierto(t));
  const resto = l.filter(t => !pend.includes(t) && !abiertos.includes(t));
  $('#lista').innerHTML =
    (pend.length ? `<div class="sec-t">Por responder (${pend.length})</div>` + pend.map(filaTicket).join('') : '') +
    (abiertos.length ? `<div class="sec-t">Abiertos y en proceso (${abiertos.length})</div>` + abiertos.map(filaTicket).join('') : '') +
    (resto.length ? `<div class="sec-t">Resueltos y cerrados (${resto.length})</div>` + resto.map(filaTicket).join('') : '');
}

async function abrirCaso(id) {
  const t = A.tickets.find(x => x.id === id);
  if (!t) return;
  if (A.cerrarCaso) { A.cerrarCaso(); A.cerrarCaso = null; }
  A.caso = id;
  const nombre = (t.usuario_nombre || '').split(' ')[0];
  const wa = t.usuario_tel ? waLink({ celular: t.usuario_tel, nombre: t.usuario_nombre }, `Hola ${nombre}, te escribimos de Llevu por tu caso "${t.asunto}". `) : '';
  const m = $('#modal');
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="cs-t">
    <div style="display:flex;align-items:flex-start;gap:10px">
      <div class="grow"><h2 id="cs-t">${esc(t.asunto)}</h2>
        <div class="dim">${esc(CATS[t.categoria] || 'Otro')} · abierto ${horaDe(t.creado_en)} · <span id="cs-estado"></span></div></div>
      <button class="btn sm" id="m-x">Cerrar</button></div>
    <div class="meta" style="margin-top:10px;align-items:center">
      <span class="badge azul">${esc(t.usuario_nombre || '—')} · ${t.rol === 'conductor' ? 'Conductor' : 'Pasajero'}</span>
      ${wa ? `<a class="btn sm wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a><a class="btn sm" href="tel:${esc(t.usuario_tel)}">Llamar ${esc(t.usuario_tel)}</a>` : ''}
      ${t.usuario_correo ? `<a class="btn sm" href="mailto:${esc(t.usuario_correo)}?subject=${encodeURIComponent('Tu caso en Llevu: ' + t.asunto)}">Correo</a>` : ''}
    </div>
    <div id="cs-sol"></div>
    <div class="chat" id="cs-chat"><div class="dim">Cargando la conversación...</div></div>
    <div class="chips">${RAPIDAS.map(x => `<button class="btn sm" data-rap="${esc(x)}">${esc(x.length > 42 ? x.slice(0, 40) + '…' : x)}</button>`).join('')}</div>
    <div class="resp"><textarea class="input grow" id="cs-txt" rows="2" maxlength="2000" placeholder="Escribe tu respuesta. Enter envía, Shift+Enter hace una línea nueva"></textarea>
      <button class="btn primary" id="cs-ok">Enviar</button></div>
    <div class="acc" style="justify-content:flex-start;margin-top:12px">
      <button class="btn sm" data-est="en_proceso">En proceso</button>
      <button class="btn sm" data-est="resuelto">Marcar resuelto</button>
      <button class="btn sm" data-est="cerrado">Cerrar caso</button>
      <button class="btn sm" data-est="abierto">Reabrir</button>
    </div>
  </div>`;
  abrirModal();
  const pintarEstado = () => {
    const x = A.tickets.find(y => y.id === id) || t;
    const e = ESTADOS_TK[x.estado] || ESTADOS_TK.abierto;
    const el = $('#cs-estado'); if (el) el.innerHTML = `<span class="badge ${e[0]}">${e[1]}</span>`;
  };
  pintarEstado();

  /* Servicio relacionado, si el caso se abrió desde un viaje o envío */
  if (t.solicitud_id) {
    let s = A.sol.find(x => x.id === t.solicitud_id);
    if (!s) { const r = await sb.from('solicitudes_detalle').select('*').eq('id', t.solicitud_id).maybeSingle(); s = r.data; }
    const el = $('#cs-sol');
    if (el && s) el.innerHTML = `<div class="ruta-txt" style="margin-top:10px"><b>Servicio relacionado:</b> ${s.tipo === 'paquete' ? 'envío' : 'viaje'} del ${horaDe(s.creado_en)} ·
      ${esc(s.origen_texto || '')} → ${esc(s.destino_texto || '')} · ${money(s.precio_final || s.precio_ofrecido)} · ${esc((ESTADO[s.estado] || [])[1] || s.estado)}
      ${s.conductor_nombre ? ' · conductor ' + esc(s.conductor_nombre) + (s.placa ? ' (' + esc(s.placa) + ')' : '') : ''}</div>`;
  }

  let primera = true;
  const cargar = async () => {
    const { data, error } = await sb.from('soporte_mensajes').select('*').eq('ticket_id', id).order('creado_en');
    if (error || A.caso !== id) return;
    const c = $('#cs-chat'); if (!c) return;
    const abajo = primera || c.scrollHeight - c.scrollTop - c.clientHeight < 80;
    c.innerHTML = data.length ? data.map(x => `<div class="msg ${esc(x.autor)}">${esc(x.texto)}<div class="h">${
      x.autor === 'sistema' ? 'Mensaje automático · ' : ''}${horaDe(x.creado_en)}${x.autor === 'soporte' ? (x.leido ? ' · leído' : ' · enviado') : ''}</div></div>`).join('')
      : '<div class="dim">Sin mensajes</div>';
    if (abajo) c.scrollTop = c.scrollHeight;
    primera = false;
    /* Lo que escribió el usuario queda leído al abrir el caso */
    if (data.some(x => x.autor === 'usuario' && !x.leido)) {
      await sb.from('soporte_mensajes').update({ leido: true }).eq('ticket_id', id).eq('autor', 'usuario').eq('leido', false);
      recargar();
    }
  };
  const ch = sb.channel('caso-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'soporte_mensajes', filter: 'ticket_id=eq.' + id }, cargar)
    .subscribe();
  const tt = setInterval(() => { cargar(); pintarEstado(); }, 8000);
  A.cerrarCaso = () => { sb.removeChannel(ch); clearInterval(tt); A.caso = null; };
  cargar();

  const enviar = async texto => {
    texto = (texto || '').trim();
    if (!texto) return;
    const b = $('#cs-ok'); if (b) b.disabled = true;
    const { error } = await sb.from('soporte_mensajes').insert({ ticket_id: id, emisor_id: A.yo, texto: texto.slice(0, 2000) });
    if (b) b.disabled = false;
    if (error) { toast(error.message, 'bad'); return false; }
    cargar(); recargar();
    return true;
  };
  const caja = $('#cs-txt');
  $('#cs-ok').onclick = async () => { if (await enviar(caja.value)) caja.value = ''; caja.focus(); };
  caja.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#cs-ok').click(); } };
  $$('#modal [data-rap]').forEach(b => b.onclick = () => { caja.value = b.dataset.rap; caja.focus(); });
  $$('#modal [data-est]').forEach(b => b.onclick = async () => {
    const { error } = await sb.from('soporte_tickets').update({ estado: b.dataset.est }).eq('id', id);
    if (error) return toast(error.message, 'bad');
    const x = A.tickets.find(y => y.id === id); if (x) x.estado = b.dataset.est;
    pintarEstado(); toast('Caso: ' + ESTADOS_TK[b.dataset.est][1]); recargar();
  });
  setTimeout(() => caja.focus(), 50);
}

/* ============================================================
   Anuncios: ventana que la app le muestra al usuario al abrirla
   ============================================================ */
const AUDIENCIA = { todos: 'Todos', pasajero: 'Pasajeros', conductor: 'Conductores' };
const FRECUENCIA = { una_vez: 'Una sola vez', cada_dia: 'Una vez al día' };
const FALTA_V5 = '<div class="vacio">Falta aplicar <b>migracion_v5.sql</b> en Supabase (SQL Editor) para usar esta sección.</div>';
function filaAnuncio(a) {
  const est = !a.activo ? ['', 'Pausado'] : vigente(a) ? ['ok', 'Publicado'] : new Date(a.desde) > Date.now() ? ['azul', 'Programado'] : ['warn', 'Vencido'];
  return `<div class="fila">
    ${a.imagen_url ? `<img class="an-img" src="${esc(a.imagen_url)}" alt="">` : '<div class="ico" style="background:#7A4DFF">ANU</div>'}
    <div style="min-width:0">
      <div class="t">${esc(a.titulo)}</div>
      <div class="ruta-txt" style="white-space:pre-line;max-height:3.2em;overflow:hidden">${esc(a.texto || '')}</div>
      <div class="meta">
        <span class="badge ${est[0]}">${est[1]}</span>
        <span class="badge">${AUDIENCIA[a.audiencia] || a.audiencia}</span>
        <span class="badge">${FRECUENCIA[a.frecuencia] || a.frecuencia}</span>
        <span class="badge">Desde ${horaDe(a.desde)}${a.hasta ? ' hasta ' + horaDe(a.hasta) : ''}</span>
        ${a.boton_url ? `<span class="badge">Botón: ${esc(a.boton_texto || 'Ver más')}</span>` : ''}
      </div>
    </div>
    <div class="acc" style="flex-direction:column;align-items:flex-end">
      <label class="swrow"><button class="sw ${a.activo ? 'on' : ''}" data-an-activo="${esc(a.id)}" aria-label="Activo"><i></i></button>Activo</label>
      <button class="btn sm" data-an-editar="${esc(a.id)}">Editar</button>
      <button class="btn sm danger" data-an-borrar="${esc(a.id)}">Borrar</button>
    </div>
  </div>`;
}
function pintarAnuncios() {
  if (!A.anunciosOk) { $('#lista').innerHTML = FALTA_V5; return; }
  const l = A.anuncios.filter(coincide);
  $('#lista').innerHTML = `<div class="cab-lista"><div class="grow dim">La app muestra cada anuncio en una ventana al abrirla, según a quién va dirigido.</div>
      <button class="btn primary sm" id="an-nuevo">Nuevo anuncio</button></div>` +
    (l.length ? l.map(filaAnuncio).join('') : `<div class="vacio">${A.q ? 'Nada coincide con la búsqueda.' : 'Aún no hay anuncios.'}</div>`);
}
/* datetime-local trabaja en hora local, sin zona */
const aLocal = iso => iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
function editarAnuncio(a) {
  const nuevo = !a;
  a = a || { titulo: '', texto: '', audiencia: 'todos', frecuencia: 'una_vez', activo: true, desde: new Date().toISOString() };
  let imagen = a.imagen_url || '';
  const m = $('#modal');
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true">
    <div style="display:flex;align-items:center;gap:10px"><h2 class="grow">${nuevo ? 'Nuevo anuncio' : 'Editar anuncio'}</h2><button class="btn sm" id="m-x">Cerrar</button></div>
    <div class="field"><label for="an-t">Título</label><input id="an-t" class="input" maxlength="80" value="${esc(a.titulo)}" placeholder="Ej: Nuevas tarifas desde el lunes"></div>
    <div class="field"><label for="an-x">Mensaje</label><textarea id="an-x" class="input" rows="4" maxlength="1500" placeholder="Lo que quieres contarles">${esc(a.texto || '')}</textarea></div>
    <div class="field"><label for="an-f">Imagen (opcional, máx. 3 MB)</label><input id="an-f" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
      <div id="an-prev"></div></div>
    <div class="form2">
      <div class="field"><label for="an-bt">Texto del botón (opcional)</label><input id="an-bt" class="input" maxlength="40" value="${esc(a.boton_texto || '')}" placeholder="Ver más"></div>
      <div class="field"><label for="an-bu">Enlace del botón (opcional)</label><input id="an-bu" class="input" value="${esc(a.boton_url || '')}" placeholder="https://… · tel:… · mailto:…"></div>
      <div class="field"><label for="an-au">Para quién</label><select id="an-au" class="input">${Object.entries(AUDIENCIA).map(([k, v]) => `<option value="${k}" ${a.audiencia === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="an-fr">Cuántas veces</label><select id="an-fr" class="input">${Object.entries(FRECUENCIA).map(([k, v]) => `<option value="${k}" ${a.frecuencia === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label for="an-de">Mostrar desde</label><input id="an-de" class="input" type="datetime-local" value="${aLocal(a.desde)}"></div>
      <div class="field"><label for="an-ha">Hasta (vacío = sin fin)</label><input id="an-ha" class="input" type="datetime-local" value="${aLocal(a.hasta)}"></div>
    </div>
    <label class="check"><input type="checkbox" id="an-ac" ${a.activo ? 'checked' : ''}> Activo (publicado)</label>
    <button class="btn primary full" id="an-ok">${nuevo ? 'Publicar anuncio' : 'Guardar cambios'}</button>
  </div>`;
  abrirModal();
  const prev = () => {
    $('#an-prev').innerHTML = imagen ? `<img class="prev-img" src="${esc(imagen)}" alt=""><button class="btn sm danger" id="an-quitar" style="margin-top:6px">Quitar imagen</button>` : '';
    const q = $('#an-quitar'); if (q) q.onclick = () => { imagen = ''; $('#an-f').value = ''; prev(); };
  };
  prev();
  $('#an-f').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 3 * 1024 * 1024) { e.target.value = ''; return toast('La imagen pesa más de 3 MB', 'bad'); }
    $('#an-prev').innerHTML = '<div class="dim">Subiendo imagen...</div>';
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const ruta = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await sb.storage.from('anuncios').upload(ruta, f, { contentType: f.type, upsert: false });
    if (error) { prev(); return toast('No se pudo subir la imagen: ' + error.message, 'bad'); }
    imagen = sb.storage.from('anuncios').getPublicUrl(ruta).data.publicUrl;
    prev();
  };
  $('#an-ok').onclick = async () => {
    const titulo = $('#an-t').value.trim(), url = $('#an-bu').value.trim();
    if (titulo.length < 2) return toast('Escribe un título', 'bad');
    if (url && !/^(https?:\/\/|tel:|mailto:)/i.test(url)) return toast('El enlace debe empezar con https://, tel: o mailto:', 'bad');
    const de = $('#an-de').value, ha = $('#an-ha').value;
    if (de && ha && new Date(ha) <= new Date(de)) return toast('La fecha "hasta" debe ser después de "desde"', 'bad');
    const datos = {
      titulo, texto: $('#an-x').value.trim(), imagen_url: imagen || null,
      boton_texto: $('#an-bt').value.trim() || null, boton_url: url || null,
      audiencia: $('#an-au').value, frecuencia: $('#an-fr').value, activo: $('#an-ac').checked,
      desde: de ? new Date(de).toISOString() : new Date().toISOString(), hasta: ha ? new Date(ha).toISOString() : null
    };
    const b = $('#an-ok'); b.disabled = true;
    const { error } = nuevo ? await sb.from('anuncios').insert(datos) : await sb.from('anuncios').update(datos).eq('id', a.id);
    b.disabled = false;
    if (error) return toast(error.message, 'bad');
    toast(nuevo ? 'Anuncio publicado' : 'Anuncio guardado');
    cerrarModal(); recargar();
  };
}

/* ============================================================
   Versión del APK: la app instalada compara su build con este y, si
   hay uno mayor, le pide al usuario descargar e instalar la nueva.
   ============================================================ */
function pintarVersion() {
  if (!A.versionOk || !A.version) { $('#lista').innerHTML = FALTA_V5; return; }
  const v = A.version;
  $('#lista').innerHTML = `<div style="padding:16px">
    <div class="kpi" style="box-shadow:none"><div class="n num">${esc(v.version)} <span class="dim">(build ${v.build})</span></div>
      <div class="l">Última versión publicada · actualizada ${hace(v.actualizado_en)}</div></div>
    <div class="meta" style="margin-top:10px">
      <span class="badge ${v.obligatoria ? 'bad' : ''}">${v.obligatoria ? 'Obligatoria: la app no deja posponerla' : 'Opcional: el usuario puede posponerla hasta el día siguiente'}</span>
      ${v.apk_url ? `<a class="badge azul" href="${esc(v.apk_url)}" target="_blank" rel="noopener">Descargar APK</a>` : '<span class="badge warn">Sin enlace del APK: la app no avisará</span>'}
    </div>
    ${v.notas ? `<p style="white-space:pre-line;margin:12px 0 0">${esc(v.notas)}</p>` : ''}
    <button class="btn primary" id="ver-editar" style="margin-top:14px">Publicar una versión nueva</button>
    <p class="dim" style="margin-top:14px">Cómo funciona: cada APK lleva su número de build (el que va después del + en <code>pubspec.yaml</code>, por ejemplo 1.3.0+5 → 5).
      Al abrir la app, si el build de aquí es mayor que el suyo, muestra una ventana para descargar e instalar la versión nueva.</p>
  </div>`;
}
function editarVersion() {
  const v = A.version || { version: '', build: 1, apk_url: '', notas: '', obligatoria: false };
  const m = $('#modal');
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true">
    <div style="display:flex;align-items:center;gap:10px"><h2 class="grow">Publicar versión nueva</h2><button class="btn sm" id="m-x">Cerrar</button></div>
    <div class="form2">
      <div class="field"><label for="vr-v">Versión</label><input id="vr-v" class="input" value="${esc(v.version)}" placeholder="1.3.0"></div>
      <div class="field"><label for="vr-b">Build (número entero)</label><input id="vr-b" class="input" type="number" min="1" step="1" value="${+v.build || 1}"></div>
    </div>
    <div class="field"><label for="vr-u">Enlace de descarga del APK (https)</label><input id="vr-u" class="input" value="${esc(v.apk_url || '')}" placeholder="https://github.com/…/Llevu-1.3.0.apk"></div>
    <div class="field"><label for="vr-n">Novedades (se muestran en la ventana)</label><textarea id="vr-n" class="input" rows="4" maxlength="1000">${esc(v.notas || '')}</textarea></div>
    <label class="check"><input type="checkbox" id="vr-o" ${v.obligatoria ? 'checked' : ''}> Obligatoria (no se puede dejar para después)</label>
    <button class="btn primary full" id="vr-ok">Guardar</button>
  </div>`;
  abrirModal();
  $('#vr-ok').onclick = async () => {
    const datos = { version: $('#vr-v').value.trim(), build: parseInt($('#vr-b').value, 10), apk_url: $('#vr-u').value.trim() || null,
                    notas: $('#vr-n').value.trim() || null, obligatoria: $('#vr-o').checked };
    if (!/^\d+\.\d+\.\d+$/.test(datos.version)) return toast('La versión va como 1.3.0', 'bad');
    if (!(datos.build >= 1)) return toast('El build debe ser un número entero', 'bad');
    if (datos.apk_url && !/^https:\/\//i.test(datos.apk_url)) return toast('El enlace debe empezar con https://', 'bad');
    if (A.version && datos.build < A.version.build && !confirm('El build es menor que el publicado. ¿Guardar igual?')) return;
    const { data, error } = await sb.from('app_version').update(datos).eq('id', 1).select().maybeSingle();
    if (error) return toast(error.message, 'bad');
    if (!data) return toast('La base no aceptó el cambio (¿la cuenta es admin?)', 'bad');
    toast('Versión publicada: las apps con un build menor pedirán actualizar');
    cerrarModal(); recargar();
  };
}

/* ---------- mapa ---------- */
let mapa, capas = [];
A.marcas = {};
function iniciarMapa() {
  mapa = L.map('mapa', { zoomControl: true }).setView([-0.1807, -78.4678], 12);
  L.tileLayer(TILES, { maxZoom: 19, subdomains: 'abcd', attribution: '&copy; OpenStreetMap &copy; CARTO' }).addTo(mapa);
}
const icono = (cls, txt, t = 22) => L.divIcon({ className: 'mk', html: `<div class="pt ${cls}">${txt}</div>`, iconSize: [t, t], iconAnchor: [t / 2, t / 2] });
function pintarMapa(enfocar) {
  if (!mapa) return;
  capas.forEach(c => mapa.removeLayer(c)); capas = []; A.marcas = {};
  const pts = [];
  const lista = ['pendientes', 'curso', 'hoy'].includes(A.tab) ? listaTab(A.tab) : A.sol.filter(s => ACTIVOS.includes(s.estado));
  lista.forEach((s, i) => {
    const a = [+s.origen_lat, +s.origen_lng], b = [+s.destino_lat, +s.destino_lng];
    const sel = A.sel === s.id;
    const tip = `<b>${s.tipo === 'paquete' ? 'Envío' : 'Viaje'}</b> · ${esc(s.pasajero_nombre || '')}<br>${esc(s.origen_texto || '')} → ${esc(s.destino_texto || '')}<br>${esc((ESTADO[s.estado] || [])[1] || s.estado)} · ${money(s.precio_final || s.precio_ofrecido)}`;
    capas.push(
      L.polyline([a, b], { color: s.estado === 'buscando' ? '#E0912A' : '#0A5AFF', weight: sel ? 5 : 3, opacity: sel ? 1 : .6, dashArray: s.estado === 'buscando' ? '6 6' : null }).addTo(mapa),
      L.marker(a, { icon: icono('a', 'A') }).addTo(mapa).bindTooltip(tip),
      L.marker(b, { icon: icono('b', 'B') }).addTo(mapa).bindTooltip(tip));
    if (!enfocar || sel) pts.push(a, b);
  });
  A.conductores.filter(enLinea).forEach(c => {
    if (c.lat == null) return;
    const p = A.perfiles[c.conductor_id] || {};
    const v = (A.vehiculos[c.conductor_id] || [])[0];
    const mk = L.marker([c.lat, c.lng], { icon: icono('c', '🚗', 26) }).addTo(mapa)
      .bindTooltip(`<b>Conductor en línea</b><br>${esc(p.nombre || 'Conductor')} ${v ? '· ' + esc(v.placa) : ''}<br>${esc(p.celular || '')} · ${hace(c.actualizado_en)}`);
    capas.push(mk); A.marcas[c.conductor_id] = mk;
    if (!enfocar) pts.push([c.lat, c.lng]);
  });
  /* Pasajeros conectados (y conductores con la app abierta pero fuera de
     línea): punto morado, gris si la app está en segundo plano. */
  const enMapa = new Set(A.conductores.filter(enLinea).map(c => c.conductor_id));
  A.presencia.filter(x => conectado(x) && x.lat != null && !enMapa.has(x.usuario_id)).forEach(x => {
    const p = A.perfiles[x.usuario_id] || {};
    const mk = L.marker([x.lat, x.lng], { icon: icono('p' + (x.app_abierta ? '' : ' dormido'), x.modo === 'conductor' ? 'C' : 'P', 20) }).addTo(mapa)
      .bindTooltip(`<b>${x.modo === 'conductor' ? 'Conductor (fuera de línea)' : 'Pasajero'}</b> · ${x.app_abierta ? 'usando la app' : 'app en segundo plano'}<br>${esc(p.nombre || '')}<br>${esc(p.celular || '')} · ${hace(x.visto_en)}`);
    capas.push(mk); A.marcas[x.usuario_id] = mk;
    if (!enfocar) pts.push([x.lat, x.lng]);
  });
  if (pts.length) mapa.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
}

/* ---------- arranque ---------- */
(async () => {
  const { data } = await sb.auth.getSession();
  const u = data.session && data.session.user;
  if (u && await esAdmin(u)) entrar(u);
  else if (u) await sb.auth.signOut();
})();
