
import {
    createUserWithEmailAndPassword,
    deleteUser,
    signOut
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";

import {
    doc,
    setDoc,
    serverTimestamp,
    collection,
    getDocs,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

// Autenticación secundaria para crear cuentas
import {
    authSecundario
} from "../firebase/auth-secundario.js";

// Firestore mantiene la conexión principal
import {
    db
} from "../firebase/firestore.js";

import {
    actualizarCuentaAdministrativa,
    eliminarCuentaAdministrativa
} from "./adminLocalService.js";


// ==========================
// CREAR USUARIO
// ==========================

export async function crearUsuario(data) {

    let cred = null;

    try {

        // 1. Crear la cuenta utilizando Authentication secundaria
        cred = await createUserWithEmailAndPassword(
            authSecundario,
            data.correo,
            data.password
        );

        const uid = cred.user.uid;

        // 2. Registrar los datos del usuario en Firestore
        await setDoc(
            doc(db, "usuarios", uid),
            {
                uid,

                usuario: data.usuario,
                nombre: data.nombre,
                ap_paterno: data.ap_paterno,
                ap_materno: data.ap_materno,
                ci: data.ci,
                correo: data.correo,
                nro_celular: data.nro_celular,
                rol: data.rol,
                sexo: data.sexo,
                fecha_nac: data.fecha_nac,

                fechaRegistro: serverTimestamp(),

                estado: data.estado
            }
        );

        // 3. Devolver el UID creado
        return uid;

    } catch (error) {

        // 4. Si falla Firestore, intentar eliminar
        // la cuenta secundaria recién creada
        if (cred?.user) {

            try {

                await deleteUser(cred.user);

            } catch (errorEliminacion) {

                console.error(
                    "No se pudo eliminar la cuenta secundaria:",
                    errorEliminacion
                );

            }

        }

        throw error;

    } finally {

        // 5. Cerrar únicamente la sesión secundaria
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


// ==========================
// ACTUALIZAR USUARIO
// ==========================

export async function actualizarUsuario(id, data) {

    if (!id) throw new Error("No se indicó el usuario que se desea actualizar.");

    const referencia = doc(db, "usuarios", id);
    const snapshot = await getDoc(referencia);

    if (!snapshot.exists()) {
        throw new Error("El usuario ya no existe en Firestore.");
    }

    const actual = snapshot.data();

    // Lista permitida: nunca se envían contraseñas ni cambios de rol.
    const camposPermitidos = [
        "usuario",
        "nombre",
        "ap_paterno",
        "ap_materno",
        "ci",
        "correo",
        "nro_celular",
        "sexo",
        "fecha_nac",
        "estado"
    ];

    const perfil = {};

    for (const campo of camposPermitidos) {
        perfil[campo] = Object.prototype.hasOwnProperty.call(data, campo)
            ? data[campo]
            : actual[campo];
    }

    return actualizarCuentaAdministrativa(id, perfil);
}


// ==========================
// OBTENER USUARIOS
// ==========================

export async function obtenerUsuarios() {

    const querySnapshot = await getDocs(
        collection(db, "usuarios")
    );

    const usuarios = [];

    querySnapshot.forEach(documento => {

        usuarios.push({
            id: documento.id,
            ...documento.data()
        });

    });

    return usuarios;

}


// ==========================
// ELIMINAR USUARIO
// ==========================

export async function eliminarUsuario(uid) {

    if (!uid) throw new Error("No se indicó el usuario que se desea eliminar.");

    // El servicio local elimina Authentication y las relaciones verificables
    // antes de borrar el documento principal de usuarios.
    return eliminarCuentaAdministrativa(uid);

}
