# Runbook de restauración y simulacro de RNF-08

Guía del propietario para restaurar el respaldo diario de Justifia y para
ejecutar el simulacro que demuestra RNF-08: **restaurar en 4 horas o menos,
con 24 horas o menos de datos perdidos**. Cubre el change `backup-restore`
(fila 20 de [`docs/roadmap.md`](./roadmap.md)).

Nada de esto corre en la aplicación: la restauración es un comando local
(`npm run backup:restore`) que ejecuta solo el propietario. Ningún valor
secreto (token, cadena de conexión, identificador de almacén) se escribe en el
repositorio, en un archivo de entorno ni en un mensaje: viven únicamente en la
sesión de la terminal y se borran al terminar.

## 1. Qué se respalda y qué se restaura

La tarea programada `/api/cron/backup` corre cada día a las 12:00 UTC (en el
plan Hobby de Vercel puede retrasarse hasta 59 minutos) y escribe, solo en el
almacén Blob privado de respaldo (`backup-blob`):

- `db/AAAA-MM-DD.ndjson.gz`: una copia completa de la base, tomada en una sola
  transacción de lectura (una sola fecha UTC por copia; una segunda corrida del
  mismo día la sobrescribe). Se conservan las siete más recientes. Lleva un
  encabezado (instante de la copia, nivel de migraciones, tablas), las filas
  de cada tabla con los padres antes que los hijos y un pie con los conteos y
  el SHA-256 del cuerpo.
- `docs/<ruta del documento>`: un espejo de los documentos de respaldo del
  almacén de producción (`justifia-production-blob`), con un máximo de 200
  documentos nuevos por corrida.

`npm run backup:restore` toma la copia más reciente de `db/`, verifica el pie,
la carga en una base **vacía y migrada** y restaura los documentos en un
almacén Blob de restauración distinto, comprobando el SHA-256 de cada uno que
lo tenga registrado.

## 2. Requisitos previos

- Una copia del repositorio con la rama que contiene el change
  (`feat/backup-restore` o `main` una vez publicado) y las dependencias
  instaladas (`npm install`). Las migraciones de `drizzle/` de esa copia deben
  ser las mismas que tenía producción cuando se hizo el respaldo: si difieren,
  la restauración se niega (`migration-level`).
- Node.js 24 LTS y una terminal: Git Bash o PowerShell en Windows.
- Acceso a Vercel (el proyecto de la aplicación, sección Storage) y a la
  consola de Neon con permiso para crear y borrar proyectos.
- Al menos un respaldo en `backup-blob`, carpeta `db/`. Anotar la fecha de la
  clave más reciente: es el instante de la copia, y de ella depende el límite de
  24 horas.
- La última corrida del respaldo con `deferred` en 0 (todos los documentos ya
  están en el espejo). Si quedan pendientes, otra corrida los copia.

Nunca se usa la base de producción como destino, ni `validacion-secretaria` ni
`validacion-estudiantes`, ni la base de la aplicación.

## 3. Variables de entorno

Se definen en la sesión de la terminal; el comando no lee archivos de entorno.

| Variable                        | Qué es                                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `RESTORE_DATABASE_URL`          | Cadena de conexión de la base destino: vacía y migrada, en el proyecto del simulacro                           |
| `RESTORE_ALLOW_WRITES`          | Confirmación de escritura; debe valer `1`                                                                      |
| `BACKUP_BLOB_READ_WRITE_TOKEN`  | Token del almacén de respaldo `backup-blob` (solo se lee de él)                                                |
| `RESTORE_BLOB_READ_WRITE_TOKEN` | Token del almacén Blob privado de restauración (nuevo, ver más abajo)                                          |
| `BLOB_READ_WRITE_TOKEN`         | Token del almacén de producción `justifia-production-blob`; obligatorio, solo se compara                       |
| `DATABASE_URL`                  | Opcional: la base de la aplicación; solo se compara. Si se define, no puede ser igual a `RESTORE_DATABASE_URL` |

`BLOB_READ_WRITE_TOKEN` y `DATABASE_URL` no se usan para escribir: el comando
los lee solo para negarse si el destino fuera el almacén o la base de
producción. Sin `BLOB_READ_WRITE_TOKEN` el comando no puede comprobarlo y se
niega.

### De dónde sale cada token, sin la CLI de Vercel

En el panel de Vercel: **Storage** → el almacén → pestaña **`.env.local`** →
**Show secret**. Se copia el valor de la variable que termina en
`BLOB_READ_WRITE_TOKEN` (empieza con `vercel_blob_rw_`) y se exporta con el nombre
de la tabla anterior.

| Almacén                                 | Variable que se define          |
| --------------------------------------- | ------------------------------- |
| `justifia-production-blob` (producción) | `BLOB_READ_WRITE_TOKEN`         |
| `backup-blob` (respaldo)                | `BACKUP_BLOB_READ_WRITE_TOKEN`  |
| Almacén nuevo de restauración (paso 4)  | `RESTORE_BLOB_READ_WRITE_TOKEN` |

El almacén de restauración se crea **aparte**: en Storage se crea un Blob
**privado** con **Create** y **no** se conecta al proyecto (**Connect Project**
inyectaría o reemplazaría el token del proyecto). Debe ser un almacén nuevo y
vacío: la restauración sobrescribe los objetos con la misma ruta, pero no
comprueba que el almacén esté vacío. Los tres almacenes deben ser distintos:
el comando compara el identificador de almacén de cada token y se niega si el
de restauración coincide con el de respaldo o con el de producción.

### Definir las variables para una sola sesión

Git Bash (los valores entre `<>` se pegan en el momento; antes de pegar un
secreto conviene ejecutar `unset HISTFILE` para que no quede en el historial):

```bash
export RESTORE_DATABASE_URL='<cadena de la base del simulacro>'
export RESTORE_ALLOW_WRITES=1
export BACKUP_BLOB_READ_WRITE_TOKEN='<token de backup-blob>'
export RESTORE_BLOB_READ_WRITE_TOKEN='<token del almacén de restauración>'
export BLOB_READ_WRITE_TOKEN='<token de justifia-production-blob>'
```

PowerShell:

```powershell
$env:RESTORE_DATABASE_URL = '<cadena de la base del simulacro>'
$env:RESTORE_ALLOW_WRITES = '1'
$env:BACKUP_BLOB_READ_WRITE_TOKEN = '<token de backup-blob>'
$env:RESTORE_BLOB_READ_WRITE_TOKEN = '<token del almacén de restauración>'
$env:BLOB_READ_WRITE_TOKEN = '<token de justifia-production-blob>'
```

Las variables viven solo en esa ventana de terminal y desaparecen al cerrarla.
Para borrarlas antes (paso 9): `unset NOMBRE` en Git Bash o
`Remove-Item Env:NOMBRE` en PowerShell, una por una.

## 4. Pasos del simulacro

Cada comando de Neon y cada creación o borrado de un almacén Blob necesita el
sí explícito del propietario para ese comando. Se anotan **tres instantes** en
UTC, con fecha y hora completas: el **inicio** del simulacro, el **instante de
la falla** y el **fin**.

1. **Verificar que hay respaldo y anotar el inicio.** Confirmar en `backup-blob`
   que existe `db/` con al menos una copia y anotar la fecha de la más
   reciente. Luego, **antes de cualquier paso manual**, anotar el instante de
   inicio:

   ```bash
   date -u +"%Y-%m-%dT%H:%M:%SZ"
   ```

   ```powershell
   (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
   ```

   También se declara el **instante de la falla** (F): el momento en que se da
   por perdida la base. Por defecto es el inicio. La pérdida de datos se mide
   como F menos el instante de la copia.

2. **Crear el proyecto de Neon** `justifia-restore-drill` en la región
   `us-east-2` con el comando (o la consola) que el propietario autorice. Es un
   proyecto aparte: no se reutiliza ninguna rama de producción. El nombre del
   host o de la base no puede contener `prod`.

3. **Migrar la base nueva.** Con `DATABASE_URL` apuntando al proyecto del
   simulacro **solo para este comando**:

   ```bash
   export DATABASE_URL='<cadena de la base del simulacro>'
   npm run db:migrate
   unset DATABASE_URL
   ```

   ```powershell
   $env:DATABASE_URL = '<cadena de la base del simulacro>'
   npm run db:migrate
   Remove-Item Env:DATABASE_URL
   ```

   `drizzle.config.ts` carga `.env` con `dotenv`, que no reemplaza una
   variable ya definida en la sesión: la cadena del simulacro prevalece. Después
   se comprueba, con consultas de solo lectura (editor SQL de Neon), que las
   migraciones están aplicadas y que `"Solicitud"` tiene 0 filas:

   ```sql
   select count(*) from drizzle."__drizzle_migrations";
   select count(*) from "Solicitud";
   ```

4. **Crear el almacén Blob de restauración**: privado, nuevo, **sin conectar al
   proyecto** (sección 3).

5. **Definir las variables** de la sección 3 en la sesión de la terminal. La
   base de la aplicación (`DATABASE_URL`) no debe quedar apuntando al destino.

6. **Ejecutar la restauración** con el inicio y la falla anotados (formato ISO
   con hora, por ejemplo `2026-11-30T14:00:00Z`):

   ```bash
   npm run backup:restore -- --drill-start <ISO> --failure-at <ISO>
   ```

   El comando escribe un informe JSON en la salida estándar. Se guarda completo.
   Códigos de salida:

   | Código | Significado                                                                                                                                |
   | ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
   | `0`    | Restaurado y verificado. El veredicto de RNF-08 está en `drill.met`, no en el código                                                       |
   | `1`    | Falló después de las guardas (conteo, hash, secuencia o error inesperado); la base se revierte, un fallo de documento deja la base cargada |
   | `2`    | Se negó **antes de escribir** nada; el campo `check` del informe dice qué guarda falló                                                     |

   Una negativa o una discrepancia se anota tal como salió y no se reintenta
   en silencio.

7. **Anotar el fin.** Es `instants.end` del informe, el instante en que
   terminó la verificación.

8. **Evaluar** el informe con la regla de la sección 6 y registrar «RNF-08
   cumplido» o «RNF-08 no cumplido», con el límite que falló.

9. **Limpiar la sesión**: borrar todas las variables de la sección 3 de la
   terminal (o cerrarla) y confirmarlo. El proyecto de Neon y el almacén de
   restauración se borran después, en la sección 7.

## 5. Cómo leer el informe

Informe de una restauración completada (`ok: true`):

| Campo                                     | Qué dice                                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `snapshotAt`                              | Instante de la copia restaurada (el encabezado del respaldo)                                               |
| `phasesMs.download`                       | Milisegundos en elegir y descargar la copia más reciente de `db/`                                          |
| `phasesMs.verify`                         | Milisegundos en verificar el pie (SHA-256) y las comprobaciones del destino                                |
| `phasesMs.load`                           | Milisegundos en vaciar las filas de arranque, cargar las tablas y reiniciar las secuencias                 |
| `phasesMs.documents`                      | Milisegundos en restaurar los documentos y comprobar su hash                                               |
| `phasesMs.total`                          | Milisegundos de todo el comando (sin los pasos manuales)                                                   |
| `tables`                                  | Filas cargadas por tabla, ya verificadas contra el pie de la copia                                         |
| `documents.restored`                      | Documentos puestos en el almacén de restauración                                                           |
| `documents.verified`                      | Restaurados cuyo SHA-256 coincide con `HuellaSha256`                                                       |
| `documents.unverified`                    | Restaurados sin hash registrado (carga de personal o anteriores a la migración 0013): no hay qué comprobar |
| `documents.missing`                       | Documentos de la base sin objeto en el espejo: se cuentan, no se restauran y no detienen el comando        |
| `instants.drillStart`, `failureAt`, `end` | Los tres instantes del simulacro                                                                           |
| `drill.restoreHours`                      | Fin menos inicio, en horas, pasos manuales incluidos                                                       |
| `drill.lossHours`                         | Falla menos instante de la copia, en horas                                                                 |
| `drill.restoreMet`, `drill.lossMet`       | Si se cumple cada límite (4 h y 24 h); se deciden con los milisegundos exactos                             |
| `drill.met`                               | Se cumplen los dos límites                                                                                 |

Informe de una negativa o un fallo (`ok: false`): `check` (qué falló),
`subject` (una tabla o la ruta de un documento, nunca contenido de filas),
`reason` (texto fijo de las negativas), `errorClass` y `code` (clase de error y
SQLSTATE, sin el texto) y `phasesMs` de las fases que sí terminaron. Nunca
aparece una cadena de conexión, un token ni un identificador de almacén.

Negativas más frecuentes (`check`, salida `2`):

| `check`                                                                     | Qué hacer                                                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `target-url-missing`, `target-url-invalid`                                  | Definir `RESTORE_DATABASE_URL` con una cadena válida                                       |
| `production-endpoint`, `production-looking-target`, `same-as-database-url`  | El destino parece producción o es la base de la aplicación: usar el proyecto del simulacro |
| `writes-not-allowed`                                                        | Definir `RESTORE_ALLOW_WRITES=1`                                                           |
| `backup-token-missing`, `restore-token-missing`, `production-token-missing` | Definir el token que falta                                                                 |
| `token-unparseable`                                                         | El valor no es un token de Vercel Blob de lectura y escritura                              |
| `restore-store-is-backup-store`, `restore-store-is-production-store`        | Crear un almacén de restauración nuevo, distinto de los otros dos                          |
| `no-snapshot`, `snapshot-unreadable`, `snapshot-invalid`                    | El almacén de respaldo no tiene una copia legible; revisar `db/`                           |
| `snapshot-checksum`                                                         | La copia está dañada (el SHA-256 del cuerpo no coincide con el pie); usar otra             |
| `migration-level`, `tables-differ`                                          | Las migraciones de la base o del código no son las de la copia                             |
| `target-not-empty`                                                          | La base destino ya tiene filas en `Solicitud` o `EventoAuditoria`: usar una base nueva     |

## 6. Regla de aprobación de RNF-08

El simulacro cumple RNF-08 solo si **todo** lo siguiente es cierto:

1. El comando terminó con código `0`.
2. `drill.met` es `true`: el fin menos el inicio es de 4 horas o menos
   (pasos manuales incluidos) y la falla menos `snapshotAt` es de 24 horas o
   menos.
3. Las tablas cargadas coinciden con el pie (el comando ya lo verifica; un
   conteo distinto termina con código `1`).
4. `documents.verified` más `documents.unverified` es igual a los documentos
   que el respaldo copió al espejo. La primera corrida del respaldo copió 1;
   las siguientes informan `copied` 0 porque solo copian lo que falta, así que
   la cuenta vigente es la cantidad de objetos bajo `docs/` en `backup-blob`.
5. `documents.missing` es igual al `missing` de la corrida del respaldo (se lee
   en el registro `backup.run` de la corrida, en los logs de Vercel, o en la
   respuesta de una corrida manual). Se esperan 2: filas anteriores al
   2026-11-14 sin archivo en ningún almacén, decisión del propietario del
   2026-11-28. Son un hallazgo ya existente, no un fallo del simulacro.

Si un límite de tiempo no se cumple, se registra «RNF-08 no cumplido» con el
límite que falló (`restoreMet` o `lossMet`) y se informa al propietario; no se
repite el simulacro en silencio. La evidencia se registra con fecha y con el
hash del commit: inicio, fin, tiempo por fase y total, `snapshotAt`, instante
de la falla, conteos por tabla frente al pie, conteos de documentos, resultado
de los hash y código de salida.

## 7. Limpieza

Con el sí explícito del propietario para cada acción, una por una:

1. Borrar el proyecto de Neon `justifia-restore-drill`, una vez aceptada la
   evidencia.
2. Borrar el almacén Blob de restauración.
3. Borrar las dos bases desechables de la prueba de la sección 8, si se
   crearon.

El almacén de producción y `backup-blob` no se tocan. La sesión de terminal ya
no debe conservar ninguna variable de la sección 3.

## 8. Prueba de ida y vuelta contra Postgres (antes del simulacro)

La suite `src/lib/backup/integration/round-trip.integration.test.ts` exporta una
base de prueba con datos ficticios y la restaura en otra base vacía y migrada,
con almacenes en memoria (no llama a Blob). Compara tabla por tabla, comprueba
que un alta nueva recibe un identificador mayor que el máximo restaurado
(incluida la tabla de auditoría particionada) y que una segunda restauración se
niega. Necesita dos bases desechables con todas las migraciones, que no sean la
de producción ni la del simulacro (esa debe seguir vacía hasta el simulacro):

| Variable                           | Qué es                                                |
| ---------------------------------- | ----------------------------------------------------- |
| `INTEGRATION_DATABASE_URL`         | Base de origen, con datos ficticios que la suite crea |
| `INTEGRATION_ALLOW_WRITES`         | Debe valer `1`                                        |
| `INTEGRATION_RESTORE_DATABASE_URL` | Base destino, vacía y migrada                         |

```bash
npm run test:integration -- round-trip
```

Sin las variables de integración la suite se omite. El destino se usa una sola
vez: la restauración carga `EventoAuditoria`, que no se puede vaciar, y una
segunda restauración en esa base se niega. Para repetir la prueba se usa una
base destino nueva.
