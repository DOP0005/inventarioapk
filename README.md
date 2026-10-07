# Inventario APK

MVP Android offline-first de inventario y punto de venta para pequeños negocios de Cuba.

## Alcance implementado

- un negocio por cuenta y una ubicación física;
- activación, propietario, empleados, roles, dispositivos y sesiones;
- catálogo con categorías, variantes, unidades/paquetes, códigos de barras y fotos;
- precios independientes en CUP y USD y tasa USD -> CUP definida por el propietario;
- entradas, costo promedio, cupos por teléfono, transferencias, ajustes y conteos físicos;
- ventas offline con pagos mixtos CUP/USD y efectivo/transferencia;
- caja, anulaciones completas autorizadas por el propietario y reportes locales;
- sincronización idempotente, conflictos recuperables y aislamiento entre negocios;
- PIN, biometría, revalidación cada siete días y respaldo de emergencia.

Fuera del MVP: clientes, deudas, descuentos, proveedores, sucursales, impresión y documentos fiscales.

## Requisitos

- Node.js
- pnpm
- Docker Desktop
- Android Studio o un teléfono Android preparado para desarrollo

## Preparación local

```powershell
pnpm install
pnpm db:up
pnpm db:migrate
```

API:

```powershell
pnpm dev:api
```

APK:

```powershell
$env:EXPO_PUBLIC_API_URL='http://10.0.2.2:3001'
pnpm dev:mobile
```

`10.0.2.2` comunica el emulador Android con Windows. En un teléfono físico se usa la IP LAN de la computadora.

## Verificación sin compilar

```powershell
pnpm test
pnpm lint
pnpm typecheck
pnpm --filter @inventario/api test:integration:mvp
```

La prueba integral requiere PostgreSQL y la API escuchando en `http://localhost:3001`.

## Documentación

- `docs/architecture.md`
- `docs/mvp-plan.md`
- `docs/implementation-status.md`
