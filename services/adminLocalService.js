import { auth } from "../firebase/auth.js";

const ADMIN_LOCAL_URL = "http://127.0.0.1:8787";

async function solicitarOperacion(ruta, datos) {
    const usuarioActual = auth.currentUser;

    if (!usuarioActual) {
        throw new Error("No hay una sesión activa. Vuelve a iniciar sesión como administrador.");
    }

    const token = await usuarioActual.getIdToken(true);
    let respuesta;

    try {
        respuesta = await fetch(`${ADMIN_LOCAL_URL}${ruta}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify(datos)
        });
    } catch (error) {
        throw new Error("No se pudo conectar con la herramienta administrativa local. Inicia admin-local y vuelve a intentarlo.");
    }

    const resultado = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok || resultado.ok !== true) {
        throw new Error(resultado.message || "La operación administrativa no pudo completarse.");
    }

    return resultado;
}

export function actualizarCuentaAdministrativa(uid, profile) {
    return solicitarOperacion("/api/admin/update-user", {
        uid,
        profile
    });
}

export function eliminarCuentaAdministrativa(uid) {
    return solicitarOperacion("/api/admin/delete-user", { uid });
}
