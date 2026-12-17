import { db } from "../firebase/firestore.js";
import { authSecundario } from "../firebase/auth-secundario.js";

import {
    createUserWithEmailAndPassword,
    deleteUser,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";

import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    query,
    serverTimestamp,
    setDoc,
    where
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

import { verificarPermisoInscripcion } from "./permisosService.js";
import { obtenerPeriodoAcademicoAbierto } from "./periodoService.js";

function crearUsuarioSistema(nombre, ci) {
    const primerNombre = nombre.trim().split(/\s+/)[0].toLowerCase();
    return `${primerNombre}_${ci.trim()}`;
}

function crearPasswordInicial(fechaNacimiento, ci) {
    if (!fechaNacimiento) return ci.trim();

    const [anio, mes, dia] = fechaNacimiento.split("-");
    return `${dia}-${mes}-${anio}`;
}

function obtenerGestion(periodo) {
    if (periodo.gestion !== undefined && periodo.gestion !== null) {
        return String(periodo.gestion);
    }

    const coincidencia = String(periodo.codigo || "").match(/\d{4}/);
    if (coincidencia) return coincidencia[0];

    throw new Error(
        "El periodo académico no contiene el año de gestión. Revise el campo gestion o el código del periodo."
    );
}

async function comprobarCIUnico(ci) {
    const q = query(
        collection(db, "usuarios"),
        where("ci", "==", ci.trim())
    );

    const snapshot = await getDocs(q);

    if (!snapshot.empty) {
        throw new Error("Ya existe un usuario registrado con ese número de CI.");
    }
}

async function comprobarAsignacionDocente(usuarioUid, carreraId, nivelId) {
    const q = query(
        collection(db, "docentes"),
        where("usuarioId", "==", usuarioUid)
    );

    const snapshot = await getDocs(q);

    const asignacionValida = snapshot.docs.some(documento => {
        const asignacion = documento.data();
        return asignacion.carreraId === carreraId &&
            asignacion.nivelId === nivelId;
    });

    if (!asignacionValida) {
        throw new Error("No tienes asignada la carrera y el nivel seleccionados.");
    }
}

async function comprobarUsuarioDocenteActivo(usuarioUid) {
    const referencia = doc(db, "usuarios", usuarioUid);
    const snapshot = await getDoc(referencia);

    if (!snapshot.exists()) {
        throw new Error("No se encontró la cuenta del docente.");
    }

    const usuario = snapshot.data();

    if (usuario.rol !== "docente" || usuario.estado === false) {
        throw new Error("La cuenta docente no está activa o no tiene el rol correspondiente.");
    }
}

// Registro integral: cuenta Authentication + documento usuarios + documento estudiantes.
// Si falla la creación del documento académico, se intenta revertir la cuenta recién creada.
export async function registrarEstudianteAutorizado(datos, docenteUid) {
    if (!docenteUid) {
        throw new Error("No se pudo identificar al docente que realiza el registro.");
    }

    const requeridos = [
        "nombre",
        "ap_paterno",
        "ci",
        "carreraId",
        "nivelId"
    ];

    for (const campo of requeridos) {
        if (!String(datos?.[campo] ?? "").trim()) {
            throw new Error(`El campo ${campo} es obligatorio.`);
        }
    }

    await comprobarUsuarioDocenteActivo(docenteUid);

    const permiso = await verificarPermisoInscripcion(docenteUid);
    if (!permiso) {
        throw new Error("No tienes una autorización vigente para registrar estudiantes.");
    }

    await comprobarAsignacionDocente(
        docenteUid,
        datos.carreraId,
        datos.nivelId
    );

    // La autorización debe corresponder al periodo académico actualmente abierto.
    const periodo = await obtenerPeriodoAcademicoAbierto();
    const periodoPermisoId = permiso.periodoRef?.id;

    if (!periodoPermisoId || periodoPermisoId !== periodo.id) {
        throw new Error(
            "Tu autorización corresponde a otro periodo académico. Solicita al administrador una autorización para el periodo abierto."
        );
    }

    await comprobarCIUnico(datos.ci);

    const usuario = crearUsuarioSistema(datos.nombre, datos.ci);
    const correo = `${usuario}@sistema.com`;
    const password = crearPasswordInicial(datos.fecha_nac, datos.ci);
    const gestion = obtenerGestion(periodo);

    let credencial = null;
    let usuarioFirestoreCreado = false;

    try {
        // Se conserva la aplicación secundaria para no cerrar la sesión principal.
        credencial = await createUserWithEmailAndPassword(
            authSecundario,
            correo,
            password
        );

        const uid = credencial.user.uid;

        await setDoc(doc(db, "usuarios", uid), {
            uid,
            usuario,
            nombre: datos.nombre.trim(),
            ap_paterno: datos.ap_paterno.trim(),
            ap_materno: datos.ap_materno?.trim() || "",
            ci: datos.ci.trim(),
            correo,
            nro_celular: datos.nro_celular?.trim() || "",
            rol: "estudiante",
            sexo: datos.sexo || "",
            fecha_nac: datos.fecha_nac || "",
            fechaRegistro: serverTimestamp(),
            estado: true
        });

        usuarioFirestoreCreado = true;

        const estudianteRef = await addDoc(collection(db, "estudiantes"), {
            usuarioId: uid,
            carreraId: doc(db, "carreras", datos.carreraId),
            nivelId: doc(db, "niveles", datos.nivelId),
            gestion
        });

        return {
            uid,
            estudianteId: estudianteRef.id,
            usuario,
            correo,
            password,
            gestion,
            permisoId: permiso.id
        };

    } catch (error) {
        // Revertir documentos/cuenta si el alta académica no pudo completarse.
        if (credencial?.user) {
            try {
                if (usuarioFirestoreCreado) {
                    await deleteDoc(doc(db, "usuarios", credencial.user.uid));
                }
                await deleteUser(credencial.user);
            } catch (errorReversion) {
                console.error("No se pudo completar la reversión del registro:", errorReversion);
                throw new Error(
                    "El registro no pudo completarse y la limpieza automática quedó incompleta. Contacta al administrador antes de volver a intentarlo."
                );
            }
        }

        if (error.code === "auth/email-already-in-use") {
            throw new Error("Ya existe una cuenta con el usuario generado. Verifica el CI y los registros existentes.");
        }

        throw error;

    } finally {
        try {
            if (authSecundario.currentUser) {
                await signOut(authSecundario);
            }
        } catch (errorCierre) {
            console.error("No se pudo cerrar la sesión secundaria:", errorCierre);
        }
    }
}

// Datos mínimos para construir el formulario del docente.
export async function obtenerAsignacionesDocente(usuarioUid) {
    if (!usuarioUid) {
        throw new Error("No se proporcionó el UID del docente.");
    }

    const q = query(
        collection(db, "docentes"),
        where("usuarioId", "==", usuarioUid)
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map(documento => ({
        id: documento.id,
        ...documento.data()
    }));
}
