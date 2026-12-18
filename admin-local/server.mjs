import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'proyecto-cea-fe5cf';
const PORT = Number(process.env.PORT || 8787);
const HOST = '127.0.0.1';
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || 'http://127.0.0.1:5500,http://localhost:5500')
    .split(',').map(value => value.trim()).filter(Boolean)
);

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  console.error('Falta GOOGLE_APPLICATION_CREDENTIALS en el archivo .env.');
  process.exit(1);
}

const appFirebase = getApps().length
  ? getApps()[0]
  : initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
const auth = getAuth(appFirebase);
const db = getFirestore(appFirebase);
const app = express();

app.disable('x-powered-by');
app.use((req, res, next) => {
  // Necesario para las solicitudes de red local desde navegadores compatibles.
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  next();
});
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error('Origen no autorizado para el servicio administrativo local.'));
  },
  methods: ['POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204
}));
app.use(express.json({ limit: '32kb' }));

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

async function requireAdmin(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) fail(401, 'No se recibió el token de sesión del administrador.');

    const decoded = await auth.verifyIdToken(token, true);
    const adminSnap = await db.collection('usuarios').doc(decoded.uid).get();
    if (!adminSnap.exists || adminSnap.get('rol') !== 'administrador' || adminSnap.get('estado') === false) {
      fail(403, 'La cuenta que inició sesión no tiene permisos de administrador.');
    }

    req.adminUid = decoded.uid;
    next();
  } catch (error) {
    res.status(error.status || 401).json({ ok: false, message: error.message || 'No fue posible validar la sesión.' });
  }
}

function text(value, max = 120) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

async function getTarget(uid) {
  if (!uid || typeof uid !== 'string' || uid.length > 128) fail(400, 'UID no válido.');
  const ref = db.collection('usuarios').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) fail(404, 'No existe el documento del usuario en Firestore.');
  const data = snap.data();
  if (data.rol === 'administrador' || data.rol === 'directora') {
    fail(403, 'Por seguridad, esta herramienta no permite editar ni eliminar cuentas administrativas.');
  }
  if (!['docente', 'estudiante'].includes(data.rol)) {
    fail(400, 'Solo se permite esta operación para docentes y estudiantes.');
  }
  return { ref, data, uid };
}

async function assertUniqueProfile(uid, profile) {
  const ci = text(profile.ci, 32);
  const usuario = text(profile.usuario, 100).toLowerCase();
  const [ciSnap, userSnap] = await Promise.all([
    db.collection('usuarios').where('ci', '==', ci).get(),
    db.collection('usuarios').where('usuario', '==', usuario).get()
  ]);
  if (ciSnap.docs.some(d => d.id !== uid)) fail(409, 'Ya existe otro usuario registrado con ese CI.');
  if (userSnap.docs.some(d => d.id !== uid)) fail(409, 'El nombre de usuario generado ya está siendo utilizado.');
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'CEA admin local', projectId: PROJECT_ID }));


app.post('/api/admin/update-user', requireAdmin, async (req, res) => {
  const uid = text(req.body?.uid, 128);

  try {
    if (!uid) fail(400, 'No se indicó el usuario.');
    if (uid === req.adminUid) {
      fail(403, 'No puedes modificar tu propia cuenta administrativa desde esta pantalla.');
    }

    const target = await getTarget(uid);
    const old = target.data;
    const incoming = req.body?.profile || {};

    const profile = {
      nombre: text(incoming.nombre, 100),
      ap_paterno: text(incoming.ap_paterno, 100),
      ap_materno: text(incoming.ap_materno, 100),
      ci: text(incoming.ci, 32),
      usuario: text(incoming.usuario, 100).toLowerCase(),
      correo: text(incoming.correo, 180).toLowerCase(),
      nro_celular: text(incoming.nro_celular, 32),
      sexo: text(incoming.sexo, 10),
      fecha_nac: text(incoming.fecha_nac, 20),
      estado: typeof incoming.estado === 'boolean'
        ? incoming.estado
        : old.estado !== false
    };

    if (
      !profile.nombre ||
      !profile.ap_paterno ||
      !profile.ci ||
      !profile.usuario ||
      !profile.correo
    ) {
      fail(400, 'Nombre, apellido paterno, CI, usuario y correo son obligatorios.');
    }

    const primerNombre = profile.nombre.trim().split(/\s+/)[0].toLowerCase();
    const usuarioEsperado = `${primerNombre}_${profile.ci}`;

    if (profile.usuario !== usuarioEsperado) {
      fail(400, 'El usuario generado no coincide con el nombre y CI.');
    }

    if (profile.correo !== `${profile.usuario}@sistema.com`) {
      fail(400, 'El correo interno no coincide con el usuario generado.');
    }

    // Validar que la fecha de nacimiento sea una fecha real YYYY-MM-DD.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.fecha_nac)) {
      fail(400, 'La fecha de nacimiento debe tener el formato YYYY-MM-DD.');
    }

    const [year, month, day] = profile.fecha_nac.split('-').map(Number);
    const birthDate = new Date(Date.UTC(year, month - 1, day));

    if (
      birthDate.getUTCFullYear() !== year ||
      birthDate.getUTCMonth() !== month - 1 ||
      birthDate.getUTCDate() !== day
    ) {
      fail(400, 'La fecha de nacimiento no es válida.');
    }

    await assertUniqueProfile(uid, profile);

    // Preparar únicamente los cambios necesarios en Authentication.
    const authUpdates = {};

    if (
      profile.correo !== old.correo ||
      profile.usuario !== old.usuario
    ) {
      authUpdates.email = profile.correo;
    }

    const displayName = [
      profile.nombre,
      profile.ap_paterno,
      profile.ap_materno
    ].filter(Boolean).join(' ');

    const nombreAnterior = [
      old.nombre,
      old.ap_paterno,
      old.ap_materno
    ].filter(Boolean).join(' ');

    if (displayName !== nombreAnterior) {
      authUpdates.displayName = displayName;
    }

    if (profile.estado !== (old.estado !== false)) {
      authUpdates.disabled = !profile.estado;
    }

    // La contraseña cambia exclusivamente cuando cambia la fecha de nacimiento.
    if (profile.fecha_nac !== old.fecha_nac) {
      authUpdates.password = `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;
    }

    // Primero guardar Firestore.
    await target.ref.update(profile);

    // Después sincronizar Authentication.
    try {
      if (Object.keys(authUpdates).length > 0) {
        await auth.updateUser(uid, authUpdates);
      }
    } catch (authError) {
      // Si Authentication falla, intentar restaurar el perfil anterior.
      try {
        await target.ref.update(old);
      } catch (rollbackError) {
        console.error('Error al restaurar Firestore:', rollbackError);

        return res.status(500).json({
          ok: false,
          message: 'Authentication no pudo actualizarse y tampoco se pudo restaurar Firestore. Se requiere revisión administrativa.'
        });
      }

      throw authError;
    }

    return res.json({
      ok: true,
      message: 'Datos y credenciales actualizados correctamente.'
    });

  } catch (error) {
    return res.status(error.status || 500).json({
      ok: false,
      message: error.message || 'No se pudo actualizar el usuario.'
    });
  }
});


async function deleteInBatches(refs) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
    await batch.commit();
  }
}

async function deleteMatchingQuery(querySnapshot, refs) {
  querySnapshot.docs.forEach(d => refs.set(d.ref.path, d.ref));
}

app.post('/api/admin/delete-user', requireAdmin, async (req, res) => {
  try {
    const uid = text(req.body?.uid, 128);
    if (uid === req.adminUid) fail(403, 'No puedes eliminar tu propia cuenta.');
    const target = await getTarget(uid);
    const role = target.data.rol;

    // Authentication se elimina primero. Si luego falla Firestore, el documento
    // principal permanece para que el administrador pueda reintentar la limpieza.
    try {
      await auth.deleteUser(uid);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }

    const refs = new Map();
    refs.set(target.ref.path, target.ref);

    if (role === 'docente') {
      const [assignmentsByUid, permissionsByUid, permissionsByRef] = await Promise.all([
        db.collection('docentes').where('usuarioId', '==', uid).get(),
        db.collection('permisosInscripcion').where('usuarioUid', '==', uid).get(),
        db.collection('permisosInscripcion').where('usuarioRef', '==', db.collection('usuarios').doc(uid)).get()
      ]);
      await deleteMatchingQuery(assignmentsByUid, refs);
      await deleteMatchingQuery(permissionsByUid, refs);
      await deleteMatchingQuery(permissionsByRef, refs);

      // Las notas pertenecen a los estudiantes: se conservan, pero se elimina
      // el vínculo docente para no dejar una referencia a una cuenta inexistente.
      const gradesByTeacher = await db.collection('calificaciones').where('docenteId', '==', uid).get();
      for (let i = 0; i < gradesByTeacher.docs.length; i += 400) {
        const batch = db.batch();
        gradesByTeacher.docs.slice(i, i + 400).forEach(grade => {
          batch.update(grade.ref, { docenteId: FieldValue.delete() });
        });
        await batch.commit();
      }
    }

    if (role === 'estudiante') {
      const studentSnap = await db.collection('estudiantes').where('usuarioId', '==', uid).get();
      const studentIds = studentSnap.docs.map(d => d.id);
      await deleteMatchingQuery(studentSnap, refs);

      for (const studentId of studentIds) {
        const grades = await db.collection('calificaciones').where('estudianteId', '==', studentId).get();
        await deleteMatchingQuery(grades, refs);
      }

      // Solo se eliminan promociones con vínculo inequívoco al estudiante.
      // Los documentos antiguos que guardan únicamente el nombre se conservan.
      const promotions = await db.collection('promociones').get();
      for (const promotion of promotions.docs) {
        const data = promotion.data();
        const linked =
          studentIds.includes(data.estudianteId) ||
          data.usuarioId === uid ||
          data.estudianteRef?.path && studentIds.some(id => data.estudianteRef.path === `estudiantes/${id}`) ||
          data.usuarioRef?.path === `usuarios/${uid}`;
        if (linked) refs.set(promotion.ref.path, promotion.ref);
      }
    }

    // La cuenta de Authentication ya fue eliminada. Se eliminan todos los
    // documentos identificados y el documento de usuarios queda al final.
    const userRef = target.ref;
    refs.delete(userRef.path);
    await deleteInBatches([...refs.values()]);
    await userRef.delete();

    return res.json({ ok: true, role, removedFirestoreDocuments: refs.size + 1, message: 'Usuario y relaciones identificadas eliminados.' });
  } catch (error) {
    return res.status(error.status || 500).json({ ok: false, message: error.message || 'La eliminación quedó incompleta. Revisa el estado y vuelve a intentar.' });
  }
});

app.use((error, _req, res, _next) => {
  res.status(error.status || 500).json({ ok: false, message: error.message || 'Error interno.' });
});

app.listen(PORT, HOST, () => {
  console.log(`CEA admin local activo en http://${HOST}:${PORT}`);
  console.log(`Proyecto Firebase: ${PROJECT_ID}`);
  console.log('Mantén esta ventana abierta mientras uses edición o eliminación de usuarios.');
});
