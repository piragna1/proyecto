# Turnera

Aplicacion web para gestionar turnos de una peluqueria/barberia.

- **Frontend:** Angular (servido en `http://localhost:4200`)
- **Backend:** Node.js + Express (API en `http://localhost:3000`)
- **Base de datos:** MySQL (`turnera`)

Incluye gestion de usuarios/roles (`cliente`, `peluquero`, `administrador`), servicios, turnos, cobros y notificaciones por WhatsApp (opcional).

## Requisitos

- [Node.js](https://nodejs.org/) (incluye npm). Probado con Node 24.
- [MySQL](https://dev.mysql.com/downloads/) en local (o un servidor MySQL accesible).
- Git (para clonar el repositorio).

## 1. Clonar e instalar dependencias

```bash
git clone https://github.com/piragna1/proyecto.git
cd proyecto
npm install
```

> El proyecto usa un unico `package.json` (frontend y backend comparten dependencias).

## 2. Configurar variables de entorno

Copiar el archivo de ejemplo y editarlo:

```powershell
Copy-Item .env.example .env
```

En Linux/macOS:

```bash
cp .env.example .env
```

Completar como minimo estas variables en `.env`:

```env
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=
DB_NAME=turnera

SUPERADMIN_EMAIL=admin@ejemplo.com
# Si la clave contiene #, dejarla entre comillas
SUPERADMIN_PASSWORD="TuClaveSegura#123"

JWT_SECRET=una_clave_larga_y_aleatoria
```

Notas:
- `JWT_SECRET` es obligatorio: si falta, el backend no inicia.
- `SUPERADMIN_EMAIL` y `SUPERADMIN_PASSWORD` son necesarios para cargar el usuario superadmin con el script de datos de prueba (paso 4).

## 3. Crear la base de datos

Ejecutar `db.sql` en MySQL. Ejemplo por consola:

```bash
mysql -u root -p < db.sql
```

Tambien se puede abrir `db.sql` y ejecutarlo desde MySQL Workbench (o cualquier cliente MySQL).

> **Advertencia:** `db.sql` es destructivo: elimina y recrea la base `turnera`.

## 4. Cargar datos de prueba (recomendado)

```bash
node backend/scripts/usersSeed.js
```

El script crea usuarios, servicios y turnos de ejemplo e imprime las credenciales por consola.

> **Advertencia:** es destructivo (regenera los datos de las tablas de prueba). Requiere `SUPERADMIN_EMAIL` y `SUPERADMIN_PASSWORD` en `.env`.

## 5. Levantar el proyecto

En dos terminales separadas:

**Terminal 1 - backend (API):**

```bash
npm run backend
```

Levanta la API en `http://localhost:3000` (con recarga automatica al cambiar archivos).

**Terminal 2 - frontend (Angular):**

```bash
npm run frontend
```

Levanta la app en `http://localhost:4200` y abre el navegador. (Alternativa: `npm start`).

## 6. Acceder a la aplicacion

1. Abrir `http://localhost:4200`.
2. Iniciar sesion con:
   - el superadmin definido en `.env` (`SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`), o
   - un usuario generado por el seed (ver la salida de `node backend/scripts/usersSeed.js`).

## Scripts disponibles

| Comando | Descripcion |
|---|---|
| `npm run backend` | Inicia la API (`node --watch backend/server.js`) |
| `npm run frontend` | Inicia Angular y abre el navegador |
| `npm start` | Inicia Angular (`ng serve`) |
| `npm run build` | Compila el frontend para produccion |
| `npm test` | Ejecuta tests |
| `npm run lint` | Ejecuta ESLint |

## Mercado Pago + ngrok (opcional)

Solo es necesario si queres probar el flujo de pago/cancelacion tardia con Mercado Pago (webhook). Sin esto, el resto de la app funciona normalmente.

1. Configurar en `.env`:
   ```env
   MP_ACCESS_TOKEN=TEST-...tu_token_de_prueba...
   FRONTEND_URL=http://localhost:4200
   BACKEND_PUBLIC_URL=
   ```
   Usar un Access Token de **prueba** de Mercado Pago. No commitear el token real.

2. Levantar el backend:
   ```bash
   npm run backend
   ```

3. Exponer el backend con una URL publica HTTPS (en otra terminal). Con [ngrok](https://ngrok.com/):
   ```bash
   ngrok http 3000
   ```
   Copiar la URL HTTPS que muestra ngrok (ej. `https://xxxx.ngrok-free.app`).

4. Actualizar `.env` con esa URL:
   ```env
   BACKEND_PUBLIC_URL=https://xxxx.ngrok-free.app
   ```

5. **Reiniciar el backend** (lee el `.env` solo al iniciar).

Detalles:
- El webhook que recibe Mercado Pago es `POST /pagos/webhook/mercadopago` (publico).
- Si `BACKEND_PUBLIC_URL` no esta configurado, la creacion de la preferencia de pago falla.
- Con el plan gratis de ngrok la URL cambia cada vez que se reinicia: hay que actualizar `BACKEND_PUBLIC_URL` y reiniciar el backend.
- Alternativa equivalente: [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) (`cloudflared tunnel --url http://localhost:3000`).

## WhatsApp (opcional)

Las notificaciones por WhatsApp son opcionales. Para habilitarlas, configurar en `.env`:

```env
NOTIFICACIONES_ACTIVO=true
WHATSAPP_PROVEEDOR=webjs
```

- `webjs`: al iniciar el backend muestra un QR en la consola para vincular WhatsApp (sesion local).
- `greenapi`: requiere `GREEN_API_URL`, `GREEN_API_ID` y `GREEN_API_TOKEN`.
- `baileys`: conexion directa (ver variables `WHATSAPP_SENDER_PHONE` / `BAILEYS_SESION_DIR`).

La app funciona sin configurar WhatsApp; en ese caso los avisos quedan omitidos/registrados segun configuracion.

## Notas

- No commitear el archivo `.env` (contiene secretos).
- El backend escucha en el puerto `3000` y el frontend consume la API en `http://localhost:3000`.
- Si cambias valores del `.env`, reinicia el backend para que tome los cambios.
