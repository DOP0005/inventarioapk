# Plan de desarrollo del MVP

## Principio de entrega

No construir primero todas las pantallas y “agregar offline después”. Eso dejaría los cimientos para el final. Cada etapa debe entregar una porción vertical que escriba localmente, sincronice, sea idempotente y pueda recuperarse de interrupciones.

## Fase 0 — Fundaciones

- Crear monorepo con `apps/mobile`, `apps/api`, `packages/contracts` y `packages/domain`.
- Configurar TypeScript estricto, lint, formato, pruebas y migraciones.
- Preparar Expo Android, SQLite y una compilación de desarrollo.
- Preparar NestJS, PostgreSQL y configuración por entornos.
- Definir identificadores, fechas, dinero, cantidades decimales y versionado de contratos.

**Salida:** APK vacía instalable, API saludable y migraciones reproducibles. No incluye funcionalidad comercial.

## Fase 1 — Núcleo offline y sincronización

- Migraciones SQLite.
- Repositorios locales y unidad de trabajo transaccional.
- `sync_outbox`, push idempotente, pull por cursor y reintentos.
- Indicador de conexión, pendientes, última sincronización y error accionable.
- Pruebas de duplicación, reordenamiento, corte de red y cierre de aplicación.

**Salida:** una entidad de prueba puede crearse offline y aparecer una sola vez en otro dispositivo.

## Fase 2 — Activación, usuarios y dispositivos

- Registro directo del negocio y propietario.
- Registro de negocio y propietario.
- Inicio de sesión online y desbloqueo offline con PIN/biometría.
- Límite de siete días offline.
- Alta, roles y desactivación de empleados.
- Registro y estado de dispositivos.

**Salida:** dos teléfonos del mismo negocio acceden solo a sus datos; otro negocio queda aislado.

## Fase 3 — Catálogo

- Categorías, productos y SKU/variantes.
- Unidades base y conversiones.
- Precio CUP, stock mínimo y código de barras.
- Captura, compresión y sincronización diferida de fotografías.
- Búsqueda y escaneo con alternativa manual.

**Salida:** catálogo completamente utilizable offline y sincronizado entre teléfonos.

## Fase 4 — Entradas, costos e inventario

- Entradas en CUP o USD con tasa histórica.
- Conversión bidireccional y costo promedio ponderado.
- Libro inmutable de movimientos.
- Proyección de stock local, total sincronizado y sin asignar.
- Asignaciones y transferencias online por el propietario.
- Alertas de stock mínimo.

**Salida:** entradas y transferencias reproducen exactamente los saldos al reconstruirlos desde movimientos.

## Fase 5 — Ventas básicas y pagos

- Carrito y búsqueda/escaneo.
- Validación contra cupo local; prohibición de stock negativo.
- Pagos mixtos en CUP/USD, efectivo/transferencia.
- Conversión con tasa histórica.
- Transacción local única: venta, líneas, pagos, salida de stock y outbox.
- Historial interno sin impresión ni cliente.

**Salida:** se puede vender sin Internet, reiniciar la APK y sincronizar sin duplicar ni perder la venta.

## Fase 6 — Caja

- Apertura con saldos CUP/USD.
- Entradas y retiros manuales con motivo.
- Separación de efectivo y transferencias.
- Cierre declarado, esperado y diferencia por moneda/método.

**Salida:** el cierre se reproduce desde ventas y movimientos, incluso después de sincronizar.

## Fase 7 — Anulaciones, devoluciones y conteos

- Anulación y devolución mediante movimientos compensatorios.
- Motivo y permisos.
- Protocolo conectado de bloqueo global para conteo.
- Ajustes por diferencia y redistribución manual de cupos.

**Salida:** no se modifica historia y ningún dispositivo puede vender durante un conteo confirmado.

## Fase 8 — Reportes y endurecimiento

- Ventas diarias y ganancia estimada.
- Existencias y stock bajo.
- Movimientos de inventario.
- Estado de frescura y sincronización en cada reporte.
- Cifrado, recuperación, exportación de emergencia y tratamiento de dispositivo perdido.
- Pruebas prolongadas con conectividad inestable y varios teléfonos reales.

**Salida:** piloto controlado con datos recuperables y criterios de soporte definidos.

## Estrategia de pruebas

- **Dominio:** unidades, conversiones, tasas, pagos mixtos, costo promedio y prohibición de negativos.
- **SQLite:** transacciones, migraciones, reconstrucción de proyecciones y persistencia tras reinicio.
- **API/PostgreSQL:** aislamiento por negocio, idempotencia, concurrencia y cursores.
- **Contrato:** compatibilidad entre versiones de APK y API.
- **Integración:** venta offline -> reconexión -> segundo teléfono.
- **Fallos:** duplicar mensajes, alterar orden, cortar conexión, cerrar proceso y llenar almacenamiento.
- **Dispositivo real:** cámara, biometría, batería, reloj incorrecto y Android con restricciones de segundo plano.

## Criterios no negociables para el piloto

- Cero acceso cruzado entre negocios.
- Cero ventas duplicadas por reintentos.
- Cero stock negativo dentro del cupo de un dispositivo.
- Ninguna venta confirmada puede quedar parcialmente registrada.
- Una venta sincronizada puede reconstruirse con pagos, costo y movimientos.
- La aplicación informa claramente si los datos son locales, están pendientes o están sincronizados.
- Existe recuperación documentada ante pérdida de conexión, conflicto o dispositivo.

## Orden posterior al MVP

1. Panel administrativo global.
2. Clientes e historial.
3. Proveedores.
4. Varias sucursales.
5. Lotes, vencimientos y series.
6. Documentación fiscal, solo después de validar requisitos legales vigentes.
