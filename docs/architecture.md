# Arquitectura técnica del MVP

## 1. Objetivo y límites

Aplicación Android de inventario y punto de venta para múltiples negocios de una sola ubicación física. La APK debe seguir operando sin Internet, admitir varios teléfonos por negocio y sincronizar cuando exista conectividad.

El MVP no incluye facturación fiscal, clientes, proveedores, crédito, descuentos, lotes, vencimientos, números de serie, sucursales ni impresión.

## 2. Decisiones principales

### Plataforma

- **APK:** React Native con Expo y TypeScript.
- **Base local:** SQLite mediante `expo-sqlite`; es la fuente inmediata de lectura y escritura de la APK.
- **Secretos:** Android Keystore mediante `expo-secure-store` para tokens y claves pequeñas; PIN o biometría solamente desbloquean la sesión local.
- **Dispositivo:** cámara con `expo-camera`, biometría con `expo-local-authentication` y archivos locales para fotografías comprimidas.
- **API:** NestJS con REST versionada. REST resulta más claro que GraphQL para lotes de operaciones, cursores e idempotencia de sincronización.
- **Base central:** PostgreSQL.
- **Imágenes en el MVP:** fotografía comprimida y sincronizada como dato del producto. El almacenamiento de objetos queda como optimización cuando el volumen lo justifique.
- **Repositorio:** monorepo TypeScript administrado con pnpm.

No se usará una plataforma de sincronización automática en el núcleo. El dominio de inventario exige reglas específicas —cupos por dispositivo, ventas indivisibles, conteos bloqueantes y auditoría— que deben controlarse explícitamente.

### Estilo arquitectónico

Monolito modular en el backend y arquitectura por funcionalidades en la APK. No se justifican microservicios para el MVP.

```text
inventarioapk/
  apps/
    mobile/       # Expo Android
    api/          # NestJS
  packages/
    contracts/    # DTO, esquemas y versiones del protocolo
    domain/       # valores, reglas puras y casos de uso compartibles
  docs/
```

Regla de dependencias:

```text
UI / HTTP -> aplicación -> dominio <- infraestructura
```

SQLite, PostgreSQL, cámara y red son detalles de infraestructura; las reglas de ventas, moneda e inventario no dependen de ellos.

## 3. Modelo offline-first

### Escritura local

Toda operación permitida offline se confirma primero en una transacción SQLite:

1. valida la regla de negocio;
2. crea el documento local, por ejemplo una venta;
3. crea sus pagos y movimientos de stock;
4. actualiza las proyecciones locales;
5. agrega una operación inmutable a `sync_outbox`.

La interfaz lee siempre SQLite. La red nunca forma parte del camino crítico de una venta.

### Protocolo de sincronización

Cada operación tendrá:

- `operation_id` generado en el teléfono;
- `business_id`, `device_id` y `user_id`;
- versión del esquema;
- fecha local informativa y fecha de recepción del servidor;
- tipo de operación y carga útil;
- estado local: pendiente, enviada, confirmada o rechazada.

Flujo:

1. **Push:** el teléfono envía lotes de operaciones pendientes.
2. **Aplicación idempotente:** PostgreSQL posee una restricción única por `operation_id`; reenviar nunca duplica una venta.
3. **Pull:** el servidor devuelve cambios posteriores al último cursor confirmado del dispositivo.
4. **Confirmación:** SQLite marca operaciones aceptadas y actualiza el cursor dentro de una transacción.

La sincronización se ejecutará al abrir o reactivar la APK, al recuperar conectividad, mediante acción manual y, como ayuda, en segundo plano. La tarea de fondo no será la garantía principal porque Android decide cuándo ejecutarla y puede diferirla.

### Conflictos

- **Ventas:** no se fusionan ni se sobrescriben; son documentos inmutables. Anular o devolver crea una operación compensatoria.
- **Stock:** se deriva de movimientos; nunca se sincroniza reemplazando un simple campo `cantidad`.
- **Catálogo:** edición optimista con `version`; un conflicto requiere elegir la versión vigente y conservar auditoría.
- **Tasa de cambio:** cada venta o entrada guarda la tasa utilizada; cambiar la tasa actual no modifica historia.
- **Imágenes:** se comprimen antes de persistirse y comparten el reintento idempotente del producto.

## 4. Inventario por dispositivo

Para impedir sobreventa con varios teléfonos offline, cada SKU dispone de cupos independientes:

```text
stock total = stock sin asignar + suma(stock asignado a dispositivos)
```

Un teléfono solo vende contra su cupo local. La asignación o transferencia de stock:

- la realiza el propietario;
- requiere conexión;
- valida el saldo disponible en el servidor;
- crea movimientos de origen y destino dentro de una transacción;
- es auditable e idempotente.

Una entrada offline aumenta inicialmente el cupo del dispositivo que la registra. Al sincronizar, el propietario puede transferir parte del saldo a otros teléfonos.

### Conteo físico

El conteo físico confirmado es autoritativo, pero jamás borra movimientos:

1. todos los dispositivos activos sincronizan;
2. cada dispositivo confirma el bloqueo de ventas;
3. el servidor abre el conteo solamente cuando no existen operaciones pendientes;
4. se cuentan los SKU;
5. las diferencias generan ajustes auditables;
6. el propietario redistribuye los cupos;
7. todos los dispositivos reciben la reapertura.

## 5. Módulos funcionales

### APK y API

- Registro directo de negocio y propietario.
- Autenticación, sesiones offline y dispositivos.
- Usuarios y roles: propietario, vendedor y almacenero.
- Catálogo, categorías, unidades, conversiones, variantes/SKU, códigos y fotos.
- Entradas y costo promedio ponderado.
- Existencias, asignaciones, transferencias, ajustes y conteos.
- Punto de venta, pagos mixtos y tasas históricas.
- Anulaciones y devoluciones.
- Apertura, movimientos y cierre de caja.
- Reportes locales.
- Sincronización y auditoría.

### Permisos mínimos

- **Propietario:** configuración, tasa, empleados, catálogo, entradas, asignaciones, conteos, ajustes, ventas, caja y reportes.
- **Almacenero:** catálogo operativo, entradas, conteos y consulta; no administra usuarios ni tasa.
- **Vendedor:** ventas, su caja y consulta de su stock asignado; la anulación completa requiere al propietario.

Las capacidades se validan en el servidor para cada operación; la interfaz oculta además las acciones no disponibles para el rol.

## 6. Entidades principales

- `business`
- `user`, `device`, `session`
- `product` (categoría, variante, unidad y código de barras)
- tasa de cambio vigente en `business`
- `inventory_movement`, `device_stock_projection`
- `stock_transfer`, `inventory_count`, `inventory_count_ack`
- entrada representada por operación y movimientos inmutables
- `sale`, `sale_line`, `payment`
- `cash_session`, `cash_movement`
- `sync_operation`, `operation_log` y cursor por dispositivo

Todas las consultas comerciales se acotan por `business_id`. El aislamiento se aplica en autenticación, servicios y transacciones PostgreSQL y se verifica mediante integración entre dos negocios.

## 7. Reglas monetarias

- CUP es la moneda contable y el precio de venta se fija en CUP.
- El propietario define la tasa vigente USD -> CUP.
- Un pago puede combinar monedas y métodos.
- Cada pago conserva moneda, importe y tasa aplicada.
- Una entrada acepta costo en CUP o USD y conserva valor original, equivalente y tasa.
- Los importes se guardan en enteros de la unidad monetaria mínima o en decimal de precisión fija; nunca en `float`.
- Las entradas recalculan el costo promedio ponderado en CUP. Las salidas conservan el costo vigente y no recalculan el promedio.

## 8. Seguridad y auditoría

- Registro inicial online del negocio y su propietario.
- Usuario y contraseña para la primera autenticación.
- Tokens y claves en almacenamiento seguro; contraseña nunca almacenada en la APK.
- PIN con derivación resistente y biometría fuerte para desbloqueo local.
- Máximo siete días sin revalidación online.
- Tokens y material de desbloqueo local protegidos por SecureStore; SQLite vive en el sandbox Android y la copia de seguridad del sistema está deshabilitada.
- Toda operación relevante registra negocio, usuario, dispositivo, identificador, fecha local, fecha del servidor y motivo cuando corresponda.
- Desactivar un usuario invalida nuevas sesiones y se aplica al dispositivo en su siguiente revalidación.

## 9. Reportes del MVP

- Ventas diarias.
- Ganancia estimada.
- Existencias totales y por dispositivo.
- Stock bajo total y del teléfono, usando mínimo configurable por SKU.
- Historial de movimientos.

Cada reporte offline indica la fecha de última sincronización y no presenta sus datos como globalmente actuales si existen operaciones pendientes.

## 10. Decisiones de operación

- Una venta solo se completa si los pagos cubren el total.
- No existe stock negativo.
- Venta, pagos, salida de stock y asiento de caja se guardan atómicamente.
- No se eliminan documentos comerciales ni movimientos.
- Los comprobantes son internos, no fiscales.
- Las tareas de sincronización toleran reintentos, lotes parciales y cierres inesperados.

## 11. Riesgos prioritarios

1. **Sincronización:** es el núcleo técnico; debe construirse y probarse antes de ampliar pantallas.
2. **Cupos de dispositivo:** reducen sobreventa, pero exigen disciplina para transferir mercancía.
3. **Conteos:** requieren que todos los dispositivos estén presentes, conectados y bloqueados.
4. **Relojes incorrectos:** el orden central depende de la secuencia del servidor, no de la hora del teléfono.
5. **Reinstalación o pérdida:** un dispositivo con operaciones no sincronizadas puede perder datos; la UI debe mostrarlo claramente y facilitar copias/exportación local de emergencia.
