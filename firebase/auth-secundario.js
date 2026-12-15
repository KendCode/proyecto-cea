
import {
    initializeApp,
    getApps
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";

import {
    getAuth
} from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";

import {
    firebaseConfig
} from "./firebase-config.js";

// Nombre exclusivo de la aplicación secundaria
const APP_NAME = "cea-registro-usuarios";

// Comprobar si la aplicación secundaria ya fue inicializada
const appExistente = getApps().find(
    app => app.name === APP_NAME
);

// Inicializar la aplicación secundaria
const appRegistro = appExistente
    || initializeApp(firebaseConfig, APP_NAME);

// Obtener la autenticación secundaria
export const authSecundario = getAuth(appRegistro);
