
import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    writeBatch,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

import {
    getAuth,
    createUserWithEmailAndPassword,
    deleteUser,
    signOut
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";

import { db } from "../firebase/firestore.js";
import { authSecundario } from "../firebase/auth-secundario.js";

const authPrincipal = getAuth();

// --------------------------------------------------
// FUNCIONES AUXILIARES
// --------------------------------------------------

function convertirFechaMilisegundos(fecha) {
    if (!fecha) return null;

    if (typeof fecha.toMillis === "function") {
        return fecha.toMillis();
    }

    if (fecha instanceof Date) {
        return fecha.getTime();
    }

    return new Date(fecha).getTime();
}

function obtenerNombre(item) {
    return item.nombre || item.descripcion || item.codigo || item.id;
}

function generarCredenciales(nombre, ci, fechaNac) {
    const primerNombre = nombre
        .trim()
        .split(/\s+/)[0]
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

    const usuario = `${primerNombre}_${ci}`;
    const correo = `${usuario}@sistema.com`;

    let password = ci;

    if (fechaNac) {
        const partes = fechaNac.split("-");
        password = `${partes[2]}-${partes[1]}-${partes[0]}`;
    }

    return { usuario, correo, password };
}

// --------------------------------------------------
// OBTENER DATOS PARA EL FORMULARIO
// --------------------------------------------------

export async function obtenerDatosInscripcion() {
    const usuarioActual = authPrincipal.currentUser;

    if (!usuarioActual) {
        throw new Error("No existe una sesión activa.");
    }

    const uid = usuarioActual.uid;

    const [
        usuarioSnap,
        periodosSnap,
        carrerasSnap,
        nivelesSnap,
        asignacionesSnap
    ] = await Promise.all([
        getDoc(doc(db, "usuarios", uid)),
        getDocs(collection(db, "periodos")),
        getDocs(collection(db, "carreras")),
        getDocs(collection(db, "niveles")),
        getDocs(query(
            collection(db, "docentes"),
            where("usuarioId", "==", uid)
        ))
    ]);

    if (!usuarioSnap.exists()) {
        throw new Error("No se encontró el usuario en Firestore.");
    }

    const usuario = {
        uid,
        ...usuarioSnap.data()
    };

    const periodos = periodosSnap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(p => p.estadoAcademico === "ABIERTO");

    const carreras = carrerasSnap.docs.map(d => ({
        id: d.id,
        ...d.data()
    }));

    const niveles = nivelesSnap.docs.map(d => ({
        id: d.id,
        ...d.data()
    }));

    const asignaciones = asignacionesSnap.docs.map(d => ({
        id: d.id,
        ...d.data()
    }));

    return {
        usuario,
        periodos,
        carreras,
        niveles,
        asignaciones
    };
}

// --------------------------------------------------
// VERIFICAR AUTORIZACIÓN PARA INSCRIBIR
// --------------------------------------------------

export async function verificarAccesoInscripcion(periodoId) {
    const usuarioActual = authPrincipal.currentUser;

    if (!usuarioActual) {
        throw new Error("No existe una sesión activa.");
    }

    const uid = usuarioActual.uid;

    const usuarioSnap = await getDoc(doc(db, "usuarios", uid));

    if (!usuarioSnap.exists()) {
        throw new Error("No se encontró el usuario.");
    }

    const usuario = usuarioSnap.data();

    const periodoRef = doc(db, "periodos", periodoId);
    const periodoSnap = await getDoc(periodoRef);

    if (!periodoSnap.exists()) {
        throw new Error("El periodo seleccionado no existe.");
    }

    const periodo = periodoSnap.data();

    if (periodo.estadoAcademico !== "ABIERTO") {
        throw new Error("El periodo académico no está abierto.");
    }

    // El administrador depende del estado general.
    if (usuario.rol === "administrador") {
        if (periodo.estadoInscripcion !== "ABIERTA") {
            throw new Error("Las inscripciones generales están cerradas.");
        }

        return {
            autorizado: true,
            permisoRef: null
        };
    }

    // El docente necesita un permiso individual vigente.
    if (usuario.rol === "docente") {
        const permisosSnap = await getDocs(query(
            collection(db, "permisosInscripcion"),
            where("usuarioUid", "==", uid)
        ));

        const ahora = Date.now();

        const permisoEncontrado = permisosSnap.docs.find(d => {
            const permiso = d.data();

            const mismoPeriodo =
                permiso.periodoRef?.path === periodoRef.path;

            const inicio = convertirFechaMilisegundos(
                permiso.fechaInicio
            );

            const fin = convertirFechaMilisegundos(
                permiso.fechaFin
            );

            return (
                mismoPeriodo &&
                permiso.estado === "ACTIVO" &&
                permiso.puedeInscribir === true &&
                inicio !== null &&
                fin !== null &&
                ahora >= inicio &&
                ahora <= fin
            );
        });

        if (!permisoEncontrado) {
            throw new Error(
                "No tienes un permiso de inscripción activo para este periodo."
            );
        }

        return {
            autorizado: true,
            permisoRef: permisoEncontrado.ref
        };
    }

    throw new Error("Tu rol no está autorizado para realizar inscripciones.");
}

// --------------------------------------------------
// BUSCAR ESTUDIANTE POR CÉDULA DE IDENTIDAD
// --------------------------------------------------

export async function buscarEstudiantePorCI(ci) {
    const consulta = await getDocs(query(
        collection(db, "usuarios"),
        where("ci", "==", ci.trim())
    ));

    if (consulta.empty) {
        return null;
    }

    const usuarioDoc = consulta.docs.find(
        d => d.data().rol === "estudiante"
    );

    if (!usuarioDoc) {
        throw new Error(
            "La cédula ya está registrada con otro tipo de usuario."
        );
    }

    const usuario = {
        id: usuarioDoc.id,
        ...usuarioDoc.data()
    };

    const estudiantesSnap = await getDocs(query(
        collection(db, "estudiantes"),
        where("usuarioId", "==", usuario.id)
    ));

    if (estudiantesSnap.empty) {
        throw new Error(
            "El usuario existe, pero no tiene un registro de estudiante."
        );
    }

    const estudianteDoc = estudiantesSnap.docs[0];

    return {
        usuario,
        estudiante: {
            id: estudianteDoc.id,
            ...estudianteDoc.data()
        }
    };
}

// --------------------------------------------------
// REGISTRAR INSCRIPCIÓN
// --------------------------------------------------

export async function registrarInscripcion(data) {
    let credencialAuth = null;

    try {
        const usuarioActual = authPrincipal.currentUser;

        if (!usuarioActual) {
            throw new Error("La sesión ha expirado.");
        }

        const uid = usuarioActual.uid;

        // Verificar autorización.
        const acceso = await verificarAccesoInscripcion(
            data.periodoId
        );

        // Obtener periodo.
        const periodoRef = doc(db, "periodos", data.periodoId);
        const periodoSnap = await getDoc(periodoRef);
        const periodo = periodoSnap.data();

        // Verificar carrera y nivel.
        const carreraRef = doc(db, "carreras", data.carreraId);
        const nivelRef = doc(db, "niveles", data.nivelId);

        const [carreraSnap, nivelSnap] = await Promise.all([
            getDoc(carreraRef),
            getDoc(nivelRef)
        ]);

        if (!carreraSnap.exists() || !nivelSnap.exists()) {
            throw new Error("La carrera o el nivel seleccionado no existe.");
        }

        // Obtener usuario que realiza la inscripción.
        const usuarioActualSnap = await getDoc(doc(db, "usuarios", uid));
        const usuarioActualData = usuarioActualSnap.data();

        // Verificar carrera asignada al docente.
        if (usuarioActualData.rol === "docente") {
            const asignacionesSnap = await getDocs(query(
                collection(db, "docentes"),
                where("usuarioId", "==", uid)
            ));

            const tieneCarrera = asignacionesSnap.docs.some(
                d => d.data().carreraId === data.carreraId
            );

            if (!tieneCarrera) {
                throw new Error(
                    "No tienes asignada la carrera seleccionada."
                );
            }
        }

        // Buscar si el estudiante ya existe.
        let estudianteExistente = null;

        if (data.ci) {
            estudianteExistente = await buscarEstudiantePorCI(data.ci);
        }

        let estudianteRef;
        let usuarioRef;
        let datosUsuarioNuevo = null;
        let esNuevoEstudiante = false;

        if (estudianteExistente) {
            // Reutilizar estudiante existente.
            usuarioRef = doc(
                db,
                "usuarios",
                estudianteExistente.usuario.id
            );

            estudianteRef = doc(
                db,
                "estudiantes",
                estudianteExistente.estudiante.id
            );

        } else {
            // Validar datos para estudiante nuevo.
            if (
                !data.nombre ||
                !data.ap_paterno ||
                !data.ci
            ) {
                throw new Error(
                    "Completa los datos personales del estudiante."
                );
            }

            const credenciales = generarCredenciales(
                data.nombre,
                data.ci,
                data.fecha_nac
            );

            const consultaUsuario = await getDocs(query(
                collection(db, "usuarios"),
                where("usuario", "==", credenciales.usuario)
            ));

            if (!consultaUsuario.empty) {
                throw new Error(
                    "El nombre de usuario ya está registrado."
                );
            }

            // Crear cuenta sin cerrar sesión principal.
            credencialAuth = await createUserWithEmailAndPassword(
                authSecundario,
                credenciales.correo,
                credenciales.password
            );

            const nuevoUid = credencialAuth.user.uid;

            usuarioRef = doc(db, "usuarios", nuevoUid);
            estudianteRef = doc(collection(db, "estudiantes"));

            datosUsuarioNuevo = {
                uid: nuevoUid,
                usuario: credenciales.usuario,
                nombre: data.nombre.trim(),
                ap_paterno: data.ap_paterno.trim(),
                ap_materno: data.ap_materno?.trim() || "",
                ci: data.ci.trim(),
                correo: credenciales.correo,
                nro_celular: data.nro_celular || "",
                rol: "estudiante",
                sexo: data.sexo || "",
                fecha_nac: data.fecha_nac || "",
                fechaRegistro: serverTimestamp(),
                estado: "ACTIVO"
            };

            esNuevoEstudiante = true;
        }

        // Evitar duplicar una inscripción del mismo periodo.
        const inscripcionesExistentes = await getDocs(query(
            collection(db, "inscripciones"),
            where("estudianteRef", "==", estudianteRef),
            where("periodoRef", "==", periodoRef)
        ));

        if (!inscripcionesExistentes.empty) {
            throw new Error(
                "Este estudiante ya tiene una inscripción en el periodo seleccionado."
            );
        }

        // Determinar número de intento y repetición.
        const historialSnap = await getDocs(query(
            collection(db, "inscripciones"),
            where("estudianteRef", "==", estudianteRef)
        ));

        const intentosAnteriores = historialSnap.docs.filter(d => {
            const inscripcion = d.data();

            return (
                inscripcion.carreraRef?.path === carreraRef.path &&
                inscripcion.nivelRef?.path === nivelRef.path
            );
        });

        const numeroIntento = intentosAnteriores.length + 1;
        const esRepeticion = numeroIntento > 1;

        // Preparar escritura atómica en Firestore.
        const batch = writeBatch(db);

        if (esNuevoEstudiante) {
            batch.set(usuarioRef, datosUsuarioNuevo);

            batch.set(estudianteRef, {
                usuarioId: usuarioRef.id,
                carreraId: carreraRef,
                nivelId: nivelRef,
                gestion: periodo.gestion
            });
        } else {
            // Actualizar datos académicos del estudiante existente.
            batch.update(estudianteRef, {
                carreraId: carreraRef,
                nivelId: nivelRef,
                gestion: periodo.gestion
            });
        }

        const inscripcionRef = doc(
            collection(db, "inscripciones")
        );

        batch.set(inscripcionRef, {
            estudianteRef,
            carreraRef,
            nivelRef,
            periodoRef,

            estado: "EN_CURSO",
            resultado: "PENDIENTE",

            numeroIntento,
            esRepeticion,

            fechaInscripcion: serverTimestamp(),
            fechaCreacion: serverTimestamp(),
            fechaActualizacion: serverTimestamp(),

            inscritoPorUid: uid,
            permisoInscripcionRef: acceso.permisoRef
        });

        await batch.commit();

        return {
            correcto: true,
            inscripcionId: inscripcionRef.id,
            estudianteNuevo: esNuevoEstudiante,
            numeroIntento,
            esRepeticion
        };

    } catch (error) {
        // Si falló Firestore, eliminar la cuenta Auth recién creada.
        if (credencialAuth?.user) {
            try {
                await deleteUser(credencialAuth.user);
            } catch (errorEliminacion) {
                console.error(
                    "No se pudo eliminar la cuenta creada:",
                    errorEliminacion
                );
            }
        }

        throw error;

    } finally {
        // Cerrar únicamente la sesión secundaria.
        try {
            if (authSecundario.currentUser) {
                await signOut(authSecundario);
            }
        } catch (errorCierre) {
            console.error(
                "Error al cerrar la sesión secundaria:",
                errorCierre
            );
        }
    }
}
