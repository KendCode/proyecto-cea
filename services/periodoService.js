
import { db } from "../firebase/firestore.js";
import {
    collection,
    getDocs
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

/**
 * Obtiene el único periodo académico abierto.
 * No utiliza el estado de inscripciones.
 */
export async function obtenerPeriodoAcademicoAbierto() {
    const snapshot = await getDocs(collection(db, "periodos"));

    const abiertos = snapshot.docs
        .map(d => ({
            id: d.id,
            ...d.data()
        }))
        .filter(p =>
            p.codigo &&
            p.estadoAcademico === "ABIERTO"
        );

    if (abiertos.length > 1) {
        throw new Error(
            "Hay más de un periodo académico abierto. Revise la colección periodos."
        );
    }

    if (abiertos.length === 0) {
        throw new Error(
            "No existe un periodo académico abierto. No se puede realizar el registro."
        );
    }

    return abiertos[0];
}
