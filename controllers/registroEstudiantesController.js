
import { auth } from "../firebase/auth.js";

import {
    obtenerAsignacionesDocente,
    registrarEstudianteAutorizado
} from "../services/registroEstudiantesService.js";

import { verificarPermisoInscripcion } from "../services/permisosService.js";
import { obtenerCarreras } from "../services/carrerasService.js";
import { obtenerNiveles } from "../services/nivelesService.js";
import { obtenerPeriodoAcademicoAbierto } from "../services/periodoService.js";

let uidDocente = null;
let asignaciones = [];
let carreras = [];
let niveles = [];

const $ = id => document.getElementById(id);

function usuarioSesion() {
    try {
        return JSON.parse(localStorage.getItem("usuario") || "{}");
    } catch {
        return {};
    }
}

function mostrarMensaje(mensaje, icono = "info", titulo = "") {
    if (window.Swal) {
        return Swal.fire({
            icon: icono,
            title: titulo || "Información",
            text: mensaje,
            confirmButtonText: "Aceptar"
        });
    }

    window.alert(mensaje);
}

function nombreCompleto(item) {
    return [item.nombre, item.ap_paterno, item.ap_materno]
        .filter(Boolean)
        .join(" ");
}

function llenarSelect(select, opciones, textoInicial) {
    if (!select) return;

    select.innerHTML =
        `<option value="">${textoInicial}</option>` +
        opciones.map(item =>
            `<option value="${item.id}">${item.nombre || item.descripcion || item.id}</option>`
        ).join("");
}

// ========================================
// MOSTRAR CARRERAS Y NIVELES ASIGNADOS
// ========================================

function renderAsignaciones() {
    const selectCarrera = $("carreraId");
    const selectNivel = $("nivelId");

    if (!selectCarrera || !selectNivel) return;

    const carreraIds = [...new Set(
        asignaciones.map(a => a.carreraId)
    )];

    const carrerasPermitidas = carreras.filter(c =>
        carreraIds.includes(c.id)
    );

    llenarSelect(
        selectCarrera,
        carrerasPermitidas,
        "Selecciona una carrera"
    );

    selectNivel.innerHTML =
        '<option value="">Selecciona un nivel</option>';

    selectCarrera.addEventListener(
        "change",
        renderNivelesPermitidos
    );

    renderNivelesPermitidos();
}

// ========================================
// MOSTRAR NIVELES EN ORDEN ACADÉMICO
// ========================================

function renderNivelesPermitidos() {
    const carreraId = $("carreraId")?.value;
    const selectNivel = $("nivelId");

    if (!selectNivel) return;

    const nivelesIds = asignaciones
        .filter(a => a.carreraId === carreraId)
        .map(a => a.nivelId);

    const nivelesPermitidos = niveles
        .filter(n => nivelesIds.includes(n.id))
        .sort((a, b) => {
            return Number(a.orden) - Number(b.orden);
        });

    llenarSelect(
        selectNivel,
        nivelesPermitidos,
        "Selecciona un nivel asignado"
    );
}

// ========================================
// VERIFICAR AUTORIZACIÓN
// ========================================

async function cargarEstadoPermiso() {
    const permiso = await verificarPermisoInscripcion(uidDocente);
    const aviso = $("estadoPermiso");

    if (!permiso) {
        if (aviso) {
            aviso.className = "alert alert-warning";

            aviso.innerHTML = `
                <i class="bi bi-exclamation-triangle-fill me-2"></i>
                No tienes una autorización vigente.
                Solicita al administrador que habilite tu registro.
            `;
        }

        if ($("formRegistroEstudiante")) {
            $("formRegistroEstudiante")
                .querySelectorAll("input, select, button")
                .forEach(c => c.disabled = true);
        }

        return false;
    }

    if (aviso) {
        const inicio = permiso.fechaInicio?.toDate?.()
            .toLocaleDateString("es-BO") || "—";

        const fin = permiso.fechaFin?.toDate?.()
            .toLocaleDateString("es-BO") || "—";

        aviso.className = "";

        aviso.innerHTML = `
            <i class="bi bi-shield-check me-2"></i>
            <strong>Autorización vigente.</strong>
            Puedes registrar varios estudiantes desde ${inicio}
            hasta el ${fin}.
        `;
    }

    return true;
}

// ========================================
// CARGAR FORMULARIO
// ========================================

async function cargarFormulario() {
    const sesion = usuarioSesion();

    uidDocente = auth.currentUser?.uid || sesion.uid;

    if (!uidDocente || sesion.rol !== "docente") {
        throw new Error(
            "No se pudo identificar una sesión docente válida. Vuelve a iniciar sesión."
        );
    }

    const [
        listaAsignaciones,
        listaCarreras,
        listaNiveles,
        periodo
    ] = await Promise.all([
        obtenerAsignacionesDocente(uidDocente),
        obtenerCarreras(),
        obtenerNiveles(),
        obtenerPeriodoAcademicoAbierto()
    ]);

    asignaciones = listaAsignaciones;
    carreras = listaCarreras;
    niveles = listaNiveles;

    if ($("periodoActual")) {
        $("periodoActual").textContent = periodo.codigo || "—";
    }

    if ($("nombreDocente")) {
        $("nombreDocente").textContent =
            nombreCompleto(sesion) || sesion.usuario || "Docente";
    }

    if ($("nombreDocenteRegistro")) {
        $("nombreDocenteRegistro").textContent =
            nombreCompleto(sesion) || sesion.usuario || "Docente";
    }

    if (!asignaciones.length) {
        throw new Error(
            "No tienes asignaciones de carrera y nivel registradas. Contacta al administrador."
        );
    }

    renderAsignaciones();

    return cargarEstadoPermiso();
}

// ========================================
// REGISTRAR ESTUDIANTE
// ========================================

async function guardarEstudiante(event) {
    event.preventDefault();

    const formulario = $("formRegistroEstudiante");

    if (!formulario) return;

    const datos = {
        nombre: $("nombre")?.value.trim(),
        ap_paterno: $("ap_paterno")?.value.trim(),
        ap_materno: $("ap_materno")?.value.trim(),
        ci: $("ci")?.value.trim(),
        nro_celular: $("nro_celular")?.value.trim(),
        sexo: $("sexo")?.value || "",
        fecha_nac: $("fecha_nac")?.value || "",
        carreraId: $("carreraId")?.value,
        nivelId: $("nivelId")?.value
    };

    if (
        !datos.nombre ||
        !datos.ap_paterno ||
        !datos.ci ||
        !datos.carreraId ||
        !datos.nivelId
    ) {
        await mostrarMensaje(
            "Completa los campos obligatorios y selecciona una asignación válida.",
            "warning",
            "Revisa el formulario"
        );

        return;
    }

    const boton = $("btnRegistrarEstudiante");
    const textoOriginal = boton?.innerHTML;

    try {
        if (boton) {
            boton.disabled = true;

            boton.innerHTML = `
                <span class="spinner-border spinner-border-sm me-2"></span>
                Registrando...
            `;
        }

        // Comprobar nuevamente la autorización.
        const permisoVigente =
            await verificarPermisoInscripcion(uidDocente);

        if (!permisoVigente) {
            throw new Error(
                "Tu autorización ya no está vigente. Solicita una nueva habilitación al administrador."
            );
        }

        const resultado =
            await registrarEstudianteAutorizado(datos, uidDocente);

        await mostrarMensaje(
            `Estudiante registrado correctamente.

Usuario: ${resultado.usuario}
Contraseña inicial: ${resultado.password}

Carrera y nivel: asignación seleccionada.

Entrega estos datos al estudiante de forma segura.`,
            "success",
            "Registro completado"
        );

        formulario.reset();

        renderNivelesPermitidos();

    } catch (error) {
        console.error(error);

        await mostrarMensaje(
            error.message || "No se pudo registrar al estudiante.",
            "error",
            "Error de registro"
        );

    } finally {
        if (boton) {
            boton.disabled = false;

            boton.innerHTML = textoOriginal ||
                '<i class="bi bi-person-plus-fill me-1"></i> Registrar estudiante';
        }
    }
}

// ========================================
// INICIALIZAR CONTROLADOR
// ========================================

document.addEventListener("DOMContentLoaded", async () => {

    $("formRegistroEstudiante")
        ?.addEventListener("submit", guardarEstudiante);

    try {
        const tienePermiso = await cargarFormulario();

        if (tienePermiso === false) return;

    } catch (error) {
        console.error(error);

        await mostrarMensaje(
            error.message || "No se pudo preparar el formulario.",
            "error",
            "No disponible"
        );
    }
});
