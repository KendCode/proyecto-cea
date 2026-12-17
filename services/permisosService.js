import { db } from "../firebase/firestore.js";

import {
    collection,
    addDoc,
    getDocs,
    getDoc,
    query,
    where,
    doc,
    updateDoc,
    serverTimestamp,
    Timestamp
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

const COLECCION = "permisosInscripcion";

function convertirFechaInicio(fecha) {
    return new Date(`${fecha}T00:00:00`);
}

function convertirFechaFin(fecha) {
    return new Date(`${fecha}T23:59:59.999`);
}

function fechaValida(fecha) {
    return fecha instanceof Date && !Number.isNaN(fecha.getTime());
}

function permisoEstaVigente(permiso, ahora = new Date()) {
    if (permiso.estado !== "ACTIVO" || permiso.puedeInscribir !== true) {
        return false;
    }

    const inicio = permiso.fechaInicio?.toDate?.();
    const fin = permiso.fechaFin?.toDate?.();

    return Boolean(inicio && fin && inicio <= ahora && fin >= ahora);
}

// ADMINISTRADOR: conceder autorización.
// Una autorización permite registrar varios estudiantes durante su vigencia.
export async function crearPermisoInscripcion(datos) {
    const {
        usuarioUid,
        periodoId,
        autorizadoPorUid,
        fechaInicio,
        fechaFin,
        motivo
    } = datos || {};

    if (!usuarioUid || !periodoId || !autorizadoPorUid) {
        throw new Error("Faltan datos obligatorios para conceder el permiso.");
    }

    if (!fechaInicio || !fechaFin) {
        throw new Error("Debes indicar la fecha de inicio y vencimiento.");
    }

    const inicio = convertirFechaInicio(fechaInicio);
    const fin = convertirFechaFin(fechaFin);

    if (!fechaValida(inicio) || !fechaValida(fin)) {
        throw new Error("Las fechas proporcionadas no son válidas.");
    }

    if (fin <= inicio) {
        throw new Error("La fecha de vencimiento debe ser posterior al inicio.");
    }

    const ahora = new Date();
    if (fin < ahora) {
        throw new Error("La fecha de vencimiento no puede estar en el pasado.");
    }

    // Comprobar que el usuario exista y sea un docente activo.
    const usuarioSnap = await getDoc(doc(db, "usuarios", usuarioUid));
    if (!usuarioSnap.exists()) {
        throw new Error("El usuario docente seleccionado ya no existe.");
    }

    const usuario = usuarioSnap.data();
    if (usuario.rol !== "docente" || usuario.estado === false) {
        throw new Error("Solo se puede autorizar a un docente activo.");
    }

    // Comprobar que el periodo exista.
    const periodoRef = doc(db, "periodos", periodoId);
    const periodoSnap = await getDoc(periodoRef);

    if (!periodoSnap.exists()) {
        throw new Error("El periodo académico seleccionado no existe.");
    }

    // No permitir dos permisos simultáneamente vigentes para el mismo docente.
    const q = query(
        collection(db, COLECCION),
        where("usuarioUid", "==", usuarioUid),
        where("estado", "==", "ACTIVO")
    );

    const snapshot = await getDocs(q);
    const tienePermisoVigente = snapshot.docs.some(documento =>
        permisoEstaVigente(documento.data(), ahora)
    );

    if (tienePermisoVigente) {
        throw new Error("Este docente ya tiene una autorización vigente.");
    }

    const nuevoPermiso = {
        usuarioUid,
        usuarioRef: doc(db, "usuarios", usuarioUid),
        autorizadoPorUid,
        periodoRef,
        puedeInscribir: true,
        estado: "ACTIVO",
        fechaInicio: Timestamp.fromDate(inicio),
        fechaFin: Timestamp.fromDate(fin),
        motivo: motivo?.trim() || "Autorización para registrar estudiantes",
        fechaCreacion: serverTimestamp(),
        fechaActualizacion: serverTimestamp()
    };

    const resultado = await addDoc(collection(db, COLECCION), nuevoPermiso);
    return resultado.id;
}

// ADMINISTRADOR: consultar todas las autorizaciones.
export async function obtenerPermisosInscripcion() {
    const snapshot = await getDocs(collection(db, COLECCION));

    return snapshot.docs.map(documento => ({
        id: documento.id,
        ...documento.data()
    }));
}

// DOCENTE: consultar sus autorizaciones.
export async function obtenerPermisosDocente(usuarioUid) {
    if (!usuarioUid) {
        throw new Error("No se proporcionó el UID del docente.");
    }

    const q = query(
        collection(db, COLECCION),
        where("usuarioUid", "==", usuarioUid)
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map(documento => ({
        id: documento.id,
        ...documento.data()
    }));
}

// DOCENTE: verificar si tiene autorización vigente.
// No consume el permiso: puede registrar varios estudiantes.
export async function verificarPermisoInscripcion(usuarioUid) {
    const permisos = await obtenerPermisosDocente(usuarioUid);
    const ahora = new Date();

    return permisos.find(permiso => permisoEstaVigente(permiso, ahora)) || null;
}

// ADMINISTRADOR: revocar autorización.
export async function revocarPermisoInscripcion(permisoId) {
    if (!permisoId) {
        throw new Error("No se indicó el permiso que se desea revocar.");
    }

    const referencia = doc(db, COLECCION, permisoId);
    const snapshot = await getDoc(referencia);

    if (!snapshot.exists()) {
        throw new Error("La autorización ya no existe.");
    }

    await updateDoc(referencia, {
        estado: "REVOCADO",
        puedeInscribir: false,
        fechaActualizacion: serverTimestamp()
    });

    return true;
}
