# Estado de implementación del MVP

Estado verificado: **funcionalmente completo para pruebas controladas sin generar APK**.

## Fundaciones y sincronización

- [x] Monorepo pnpm con Expo, NestJS, contratos y dominio compartido.
- [x] SQLite local, PostgreSQL central y migraciones reproducibles.
- [x] Outbox, push idempotente, pull incremental por secuencia y reintentos.
- [x] Recuperación automática de proyecciones cuando el servidor rechaza operaciones.
- [x] Estado visible de conexión, frescura, pendientes y rechazados.
- [x] Sincronización al iniciar, reactivar, recuperar red y por acción manual.

## Acceso y seguridad

- [x] Registro directo del negocio y propietario.
- [x] Registro de negocio y propietario, login y aislamiento entre negocios.
- [x] Contraseñas con scrypt y tokens opacos vinculados a usuario/dispositivo.
- [x] Propietario, vendedor y almacenero con autorización en servidor y UI.
- [x] Alta/desactivación de empleados y desactivación de dispositivos con revocación.
- [x] PIN local derivado con PBKDF2-SHA256, biometría y recuperación online.
- [x] Revalidación online obligatoria después de siete días.
- [x] Cierre de sesión seguro: no borra una sesión con operaciones pendientes.
- [x] Tokens en SecureStore, respaldo Android deshabilitado y exportación de emergencia.

## Catálogo e inventario

- [x] Categorías, productos, variantes/SKU, unidades base y paquetes convertibles.
- [x] Precios independientes CUP/USD, stock mínimo y tasa configurable.
- [x] Código de barras, búsqueda, escaneo, cámara y fotografía comprimida.
- [x] Edición optimista con versión y resolución visible de conflictos.
- [x] Entradas CUP/USD, equivalencia histórica y costo promedio ponderado.
- [x] Libro de movimientos, stock total y cupo independiente por teléfono.
- [x] Transferencias conectadas, idempotentes y reintentables.
- [x] Conteos físicos autoritativos con bloqueo, ACK posterior al pull, ajustes y cancelación.

## Punto de venta y caja

- [x] Carrito, búsqueda/escaneo y validación contra stock local.
- [x] Venta atómica offline: líneas, pagos, stock, caja y outbox.
- [x] Pagos exactos y mixtos CUP/USD, efectivo/transferencia, con tasa histórica.
- [x] Prohibición de stock negativo y de efectivo disponible negativo.
- [x] Historial interno sin cliente, descuento, deuda ni impresión.
- [x] Anulación total compensatoria, solo por propietario, incluso desde otro teléfono.
- [x] Apertura, entradas/retiros manuales y cierre con esperado, declarado y diferencia.

## Reportes y recuperación

- [x] Ventas diarias, importe y ganancia estimada.
- [x] Existencias totales/locales, stock bajo y últimos movimientos.
- [x] Fecha de última sincronización y conteos de pendientes/rechazados.
- [x] Exportación JSON de emergencia con datos locales y outbox.

## Evidencia automatizada

- [x] Pruebas de dominio, contratos, API y lógica móvil.
- [x] Apertura y migración real del esquema SQLite.
- [x] TypeScript estricto y lint.
- [x] Integración API/PostgreSQL: dos dispositivos, monedas, caja, ventas, reintentos, anulación, conteo, roles, revocación y aislamiento multi-negocio.

## Límites deliberados del piloto

- La foto comprimida viaja dentro de la sincronización; moverla a almacenamiento de objetos es una optimización posterior.
- SQLite queda protegido por el sandbox de Android y `allowBackup=false`; no se incorporó SQLCipher porque exige cambiar el runtime nativo y generar una APK, acción excluida de esta validación.
- El bloqueo de conteo exige que todos los teléfonos activos se conecten y confirmen haber recibido la operación.
- El respaldo de emergencia se exporta; la restauración se realiza mediante soporte y todavía no tiene pantalla automática.
- Falta la validación manual final en varios teléfonos Android reales (cámara, biometría y redes inestables), porque no se generó una compilación por instrucción explícita.
