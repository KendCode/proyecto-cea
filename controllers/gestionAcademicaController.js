import {
    abrirGestion, cerrarGestion, cargarDashboardGestion,
    cargarPeriodosDisponibles, cambiarEstadoInscripciones,
    obtenerSugerenciaSiguientePeriodo, crearPeriodo
} from "../services/promocionService.js";

const $ = id => document.getElementById(id);
const abrirModal = id => $(id)?.classList.add("show");
const cerrarModal = id => $(id)?.classList.remove("show");

function notificar(texto, tipo = "info") {
    let contenedor = $("toastContainer");
    if (!contenedor) {
        contenedor = document.createElement("div");
        contenedor.id = "toastContainer";
        contenedor.className = "toast-container";
        document.body.appendChild(contenedor);
    }
    const toast = document.createElement("div");
    toast.className = `toast toast-${tipo}`;
    toast.setAttribute("role", "status");
    toast.textContent = texto;
    contenedor.appendChild(toast);
    window.setTimeout(() => toast.remove(), 4500);
}
function mostrarMensaje(id, texto, tipo = "info") {
    const el = $(id); if (!el) return;
    el.textContent = texto;
    el.className = `modal-feedback ${tipo}`;
}
function bloquear(boton, estado) { if (boton) { boton.disabled = estado; boton.dataset.loading = estado ? "1" : "0"; } }
function hoyISO() {
    const d = new Date();
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}
function sumarDiasISO(fecha, dias) {
    const d = new Date(`${fecha}T12:00:00`); d.setDate(d.getDate() + dias);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}
function actualizarPreview() {
    const semestre = Number($("nuevoSemestre")?.value || 1);
    const gestion = $("nuevaGestion")?.value || "2027";
    const codigo = `${semestre === 1 ? "I" : "II"}-${gestion}`;
    if ($("codigoPeriodoPreview")) $("codigoPeriodoPreview").textContent = codigo;
}
async function prepararFormularioPeriodo() {
    const sugerencia = await obtenerSugerenciaSiguientePeriodo();
    $("nuevoSemestre").value = String(sugerencia.semestre);
    $("nuevaGestion").value = String(sugerencia.gestion);
    const hoy = hoyISO();
    // Fechas iniciales orientativas; el administrador debe revisarlas antes de guardar.
    $("fechaInicioPeriodo").value = hoy;
    $("fechaFinPeriodo").value = sumarDiasISO(hoy, 180);
    $("fechaInicioInscripcion").value = hoy;
    $("fechaFinInscripcion").value = sumarDiasISO(hoy, 30);
    actualizarPreview();
    mostrarMensaje("mensajeCrearPeriodo", "Revise y ajuste las fechas oficiales antes de guardar.");
}

async function ejecutarConfirmacion({ botonId, modalId, accion, exito }) {
    const boton = $(botonId); bloquear(boton, true);
    try { await accion(); cerrarModal(modalId); notificar(exito, "success"); }
    catch (e) { console.error(e); notificar(e.message || "No se pudo completar la operación.", "error"); }
    finally { bloquear(boton, false); }
}

document.addEventListener("DOMContentLoaded", async () => {
    try { await cargarDashboardGestion(); }
    catch (e) { console.error(e); notificar(e.message || "No se pudo cargar Gestión Académica.", "error"); }

    $("btnCrearPeriodo")?.addEventListener("click", async () => {
        try { await prepararFormularioPeriodo(); abrirModal("modalCrearPeriodo"); }
        catch (e) { console.error(e); notificar(e.message || "No se pudo sugerir el siguiente periodo.", "error"); }
    });
    $("nuevoSemestre")?.addEventListener("change", actualizarPreview);
    $("nuevaGestion")?.addEventListener("input", actualizarPreview);

    $("confirmarCrearPeriodo")?.addEventListener("click", async () => {
        const boton = $("confirmarCrearPeriodo"); bloquear(boton, true);
        mostrarMensaje("mensajeCrearPeriodo", "Guardando periodo en Firestore...");
        try {
            const codigo = await crearPeriodo({
                semestre: $("nuevoSemestre").value,
                gestion: $("nuevaGestion").value,
                fechaInicio: $("fechaInicioPeriodo").value,
                fechaFin: $("fechaFinPeriodo").value,
                fechaInicioInscripcion: $("fechaInicioInscripcion").value,
                fechaFinInscripcion: $("fechaFinInscripcion").value
            });
            cerrarModal("modalCrearPeriodo");
            notificar(`El periodo ${codigo} fue creado. Se encuentra cerrado y no está activo.`, "success");
        } catch (e) {
            console.error(e); mostrarMensaje("mensajeCrearPeriodo", e.message || "No se pudo crear el periodo.", "error");
        } finally { bloquear(boton, false); }
    });

    $("btnAbrirGestion")?.addEventListener("click", async () => {
        try { await cargarPeriodosDisponibles(); abrirModal("modalAbrir"); }
        catch (e) { console.error(e); notificar(e.message, "error"); }
    });
    $("confirmarAbrir")?.addEventListener("click", () => ejecutarConfirmacion({
        botonId:"confirmarAbrir", modalId:"modalAbrir",
        accion:() => abrirGestion($("gestionNueva").value),
        exito:"El periodo existente fue activado correctamente."
    }));

    $("btnCerrarGestion")?.addEventListener("click", () => abrirModal("modalCerrarGestion"));
    $("confirmarCerrarGestion")?.addEventListener("click", () => ejecutarConfirmacion({
        botonId:"confirmarCerrarGestion", modalId:"modalCerrarGestion",
        accion:cerrarGestion, exito:"El periodo académico fue cerrado."
    }));

    $("btnAbrirInscripciones")?.addEventListener("click", () => abrirModal("modalAbrirInscripciones"));
    $("confirmarAbrirInscripciones")?.addEventListener("click", () => ejecutarConfirmacion({
        botonId:"confirmarAbrirInscripciones", modalId:"modalAbrirInscripciones",
        accion:() => cambiarEstadoInscripciones("ABIERTA"), exito:"Las inscripciones fueron habilitadas."
    }));

    $("btnCerrarInscripciones")?.addEventListener("click", () => abrirModal("modalCerrarInscripciones"));
    $("confirmarCerrarInscripciones")?.addEventListener("click", () => ejecutarConfirmacion({
        botonId:"confirmarCerrarInscripciones", modalId:"modalCerrarInscripciones",
        accion:() => cambiarEstadoInscripciones("CERRADA"), exito:"Las inscripciones fueron cerradas."
    }));

    $("btnProcesarPromociones")?.addEventListener("click", () => abrirModal("modalPromociones"));

    document.querySelectorAll("[data-cerrar-modal]").forEach(boton => boton.addEventListener("click", () => cerrarModal(boton.dataset.cerrarModal)));
    document.querySelectorAll(".modal-backdrop").forEach(modal => modal.addEventListener("click", evento => {
        if (evento.target === modal) cerrarModal(modal.id);
    }));
    document.addEventListener("keydown", evento => {
        if (evento.key === "Escape") document.querySelectorAll(".modal-backdrop.show").forEach(modal => cerrarModal(modal.id));
    });
});

window.cerrarModalGestion = cerrarModal;
