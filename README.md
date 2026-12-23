# Panaderías · API de inventario

Servicio Express independiente con SQLite local. Requiere Node.js 22.13 o superior.

1. Instalá las dependencias con `npm ci`.
2. Ejecutá `npm run dev`. La API escucha en [127.0.0.1:4311](http://127.0.0.1:4311/api/stock/1).
3. Ejecutá `npm test` para probar la lógica en memoria.

Los saldos e historial se guardan en `data/demo.sqlite`, excluido de Git. Para usar datos temporales ejecutá `npm run dev -- --memory`. Podés cambiar el puerto con `PANADERIAS_PORT`.

La API solo sirve para probar en una computadora. Todavía no hay autenticación ni permisos de empleados. Mantenela en localhost. Los datos iniciales son ficticios.

Cada POST a `/api/movimientos` requiere `requestId` (UUID v4 en minúsculas), `branch`, `code`, `kind` y `units`. Reutilizá el identificador solo para reintentar la misma operación. La API devuelve el inventario actualizado sin repetir el movimiento. Cambiar sus datos usando el mismo identificador devuelve 409. La tabla de identificadores se crea automáticamente al abrir la base existente.
