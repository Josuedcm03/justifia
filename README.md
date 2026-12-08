<div align="center">

<img src="docs/assets/readme/uam-escudo.png" alt="Escudo de la Universidad Americana" width="88">

<h1>Justifia</h1>

<p>Sistema web para presentar, validar y resolver las justificaciones de inasistencia<br>
de la Facultad de Ingeniería y Arquitectura de la Universidad Americana.</p>

<p>
<a href="https://justifia-blue.vercel.app"><strong>Ver el sistema</strong></a>
&nbsp;·&nbsp;
<a href="https://drive.google.com/drive/folders/1ABaftEwlHieMwuTkgEADzY45R8uWidOT">Video de demostración</a>
&nbsp;·&nbsp;
<a href="docs/requirements.md">Requisitos</a>
&nbsp;·&nbsp;
<a href="docs/setup-local.md">Guía de instalación</a>
</p>

<p>
<img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white">
<img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="PostgreSQL en Neon" src="https://img.shields.io/badge/PostgreSQL-Neon-4169E1?style=flat-square&logo=postgresql&logoColor=white">
<img alt="Desplegado en Vercel" src="https://img.shields.io/badge/Vercel-desplegado-000000?style=flat-square&logo=vercel&logoColor=white">
</p>

</div>

<br>

<p align="center">
<img src="docs/assets/readme/revision-solicitud.jpg" alt="Pantalla de revisión de una solicitud: datos leídos del documento, señales de validación y botones de decisión" width="100%">
<br>
<sub>La secretaría académica revisa una solicitud con los datos que el sistema leyó de la constancia y las señales que generaron las reglas.</sub>
</p>

## Por qué existe

En la FIA, la justificación de una inasistencia es un trámite manual. El
estudiante entrega una constancia, la secretaría académica la examina con
base en su experiencia y luego avisa a cada docente por separado. El reglamento
(REG-DACA-003-0424, art. 33 y 34) define las causas válidas, pero no dice cómo
examinar el documento. En las entrevistas del diagnóstico aparecieron
constancias con fechas que no coincidían y justificaciones repetidas.

Justifia recibe la solicitud en línea, lee los datos del documento con un
modelo de OCR y aplica reglas deterministas que proponen un veredicto. La
decisión siempre la toma una persona: el modelo solo extrae datos.

> [!NOTE]
> Justifia es el producto de una tesis de grado. La instancia publicada usa
> solo datos y documentos ficticios; ni la FIA ni la UAM la usan todavía de
> forma institucional.

## Cómo funciona

```mermaid
flowchart LR
    A["Estudiante<br/>presenta la solicitud"] --> B["NuExtract3<br/>lee el documento"]
    B --> C["Reglas<br/>señales y veredicto"]
    C --> D{"Secretaría<br/>académica"}
    D -- Aprueba --> E["Correo a<br/>los docentes"]
    D -- Rechaza --> G["Solicitud<br/>cerrada"]
    D -. Devuelve para corrección .-> A
    D <-- Escala y recibe respuesta --> F["Coordinación<br/>de carrera"]
```

1. El estudiante completa un formulario de cuatro pasos: causa y fechas,
   asignaturas afectadas, documentos de respaldo (hasta 5 archivos PDF, PNG o
   JPEG de 10 MB cada uno) y consentimiento.
2. El sistema extrae del documento el nombre, el emisor, la fecha de emisión y
   el periodo de reposo.
3. Las reglas comparan esos datos con la solicitud y marcan lo que no cuadra:
   presentación tardía, fechas incoherentes o no cubiertas, emisor reincidente,
   archivo repetido. Las señales orientan la revisión, pero no cambian el
   estado de la solicitud.
4. La secretaría trabaja una cola ordenada por el plazo de remisión de dos
   días hábiles y decide: aprobar, devolver para corrección, rechazar o
   escalar el caso a la coordinación de carrera. La coordinación responde,
   pero la decisión final vuelve a la secretaría.
5. Al aprobar, cada docente recibe un correo con las asignaturas en las que el
   estudiante está inscrito. Si un envío falla, una tarea diaria lo reintenta.

| Rol                     | Qué hace en el sistema                                                  |
| ----------------------- | ----------------------------------------------------------------------- |
| Estudiante              | Declara su inscripción, presenta solicitudes y consulta su estado       |
| Secretaría académica    | Decide cada solicitud y mantiene el catálogo de asignaturas y docentes  |
| Coordinación de carrera | Responde los casos escalados de su carrera y descarga reportes en Excel |
| Administrador           | Crea las cuentas de coordinación                                        |
| Docente                 | No inicia sesión: recibe la notificación por correo                     |

<table>
  <tr>
    <td width="66%"><img src="docs/assets/readme/cola-revision.png" alt="Cola de revisión de la secretaría académica"></td>
    <td width="34%"><img src="docs/assets/readme/nueva-solicitud.png" alt="Primer paso de una nueva solicitud en un teléfono"></td>
  </tr>
  <tr>
    <td><sub>Cola de revisión, ordenada por vencimiento del plazo.</sub></td>
    <td><sub>Nueva solicitud en un teléfono de 360 px.</sub></td>
  </tr>
</table>

## Resultados de la evaluación

La versión `v1.0.0` se evaluó con estudiantes de la FIA y con la secretaria
académica, usando documentos ficticios.

| Indicador                                | Resultado                                                             |
| ---------------------------------------- | --------------------------------------------------------------------- |
| Requisitos de prioridad alta             | 21 de 21 cumplidos                                                    |
| Pruebas automatizadas                    | 12.172 de 12.172 aprobadas en 441 archivos                            |
| Pruebas de integración contra PostgreSQL | 29 de 29 aprobadas                                                    |
| Estudiantes (n = 8)                      | 81,3 % de las tareas completadas; mediana SUS de 90                   |
| Secretaria académica (n = 1)             | 7 de 7 tareas sin ayuda; SUS de 100                                   |
| Lectura de documentos                    | Nombre y fecha de emisión correctos en 21 de 21; 0 valores inventados |
| Avisos a docentes                        | 4 de 4 enviados al docente correcto                                   |

La cifra de pruebas es alta porque cada regla se escribió empezando por su
prueba, y muchos archivos repiten el mismo caso para cada rol, idioma o valor
límite. Es una evaluación formativa con una muestra pequeña: no mide una
reducción del tiempo del trámite.

## Arquitectura

El dominio no conoce a sus proveedores. Cada servicio externo entra por un
puerto (`ports.ts`) con un adaptador real y uno falso para las pruebas, así
que la extracción, el correo y el almacenamiento se pueden cambiar sin tocar
las reglas.

```mermaid
flowchart LR
    UI["Interfaz web<br/>Next.js App Router"] --> D
    CRON["Vercel Cron<br/>tareas diarias"] --> D
    subgraph D["Dominio · src/lib"]
        direction TB
        D1["Ingesta y revisión"]
        D2["Motor de señales"]
        D3["Remisión y escalamiento"]
    end
    D --> DB[("PostgreSQL<br/>Neon")]
    D -. puerto .-> BLOB["Vercel Blob<br/>documentos privados"]
    D -. puerto .-> OCR["NuExtract3<br/>llama.cpp en Modal"]
    D -. puerto .-> MAIL["Resend<br/>correo"]
```

| Capa          | Tecnología                                                                             |
| ------------- | -------------------------------------------------------------------------------------- |
| Aplicación    | Next.js 16 (App Router), React 19, TypeScript 5                                        |
| Interfaz      | Tailwind CSS 4, shadcn/ui, Base UI, TanStack Table, next-intl (es / en)                |
| Datos         | PostgreSQL en Neon, Drizzle ORM, validación con Zod                                    |
| Autenticación | Sesiones JWT con `jose` en cookie httpOnly, contraseñas con bcrypt                     |
| Documentos    | Vercel Blob privado, `sharp` y `unpdf` para preparar las imágenes                      |
| Extracción    | NuExtract3 (Apache 2.0) sobre llama.cpp, desplegado en Modal con GPU                   |
| Correo        | Resend                                                                                 |
| Pruebas       | Vitest, Testing Library                                                                |
| Despliegue    | Vercel; Vercel Cron corre a diario los reintentos, la retención de datos y el respaldo |

<details>
<summary>Estructura del repositorio</summary>

```text
src/
├── app/            Rutas: (auth), (dashboard), api/ y páginas públicas
├── lib/            Dominio por módulo: intake, signals, extraction, remission,
│                   escalation, reports, catalog, audit, auth…
├── db/             Esquema de Drizzle y datos semilla
├── components/     Componentes de interfaz y tablas
└── i18n/           Configuración de idiomas
drizzle/            Migraciones SQL
infra/modal/        Despliegue del servidor de NuExtract3 en Modal
openspec/           Especificaciones y cambios archivados (SDD)
docs/               Requisitos, roadmap, sistema de diseño y guía local
```

</details>

## Ejecutar en local

Requisitos: Node.js 24 y una rama de desarrollo propia en Neon. La extracción
de documentos es opcional; sin ella, los documentos quedan como pendientes y
el resto del sistema funciona igual.

```bash
npm install
cp .env.example .env        # completar DATABASE_URL y AUTH_SECRET
npm run db:migrate
npm run db:seed             # roles y usuarios del personal
npm run dev                 # http://localhost:3000
```

> [!IMPORTANT]
> `db:migrate` y `db:seed` escriben en la base indicada en `DATABASE_URL`.
> Conviene usar siempre una rama de desarrollo, nunca la de producción.

| Variable                                   | Uso                                                           |
| ------------------------------------------ | ------------------------------------------------------------- |
| `DATABASE_URL`, `AUTH_SECRET`              | Obligatorias. Conexión a PostgreSQL y firma de sesiones       |
| `BLOB_READ_WRITE_TOKEN`                    | Subida de documentos a Vercel Blob                            |
| `EXTRACTION_API_URL`, `EXTRACTION_API_KEY` | Servidor de NuExtract3                                        |
| `RESEND_API_KEY`, `MAIL_FROM`              | Envío de correos                                              |
| `APP_BASE_URL`, `CRON_SECRET`              | Enlaces en los correos y protección de las tareas programadas |
| `BACKUP_BLOB_READ_WRITE_TOKEN`             | Respaldo diario en un almacén separado                        |
| `REGISTRATION_OPEN`                        | Abre el autorregistro de estudiantes                          |

La [guía de instalación](docs/setup-local.md) explica cómo levantar el
servidor del modelo con Docker y una GPU, o sin GPU.

## Pruebas

```bash
npm run typecheck
npm run lint
npm test
```

`npm test` no toca ninguna base de datos. Las pruebas de integración de
`src/lib/data/integration/` sí lo hacen: ejecutan la capa de datos real contra
PostgreSQL para que sea la base la que resuelva las carreras (un solo borrador
activo, un solo envío exitoso, máximo 5 documentos).

```bash
INTEGRATION_DATABASE_URL="<rama desechable>" INTEGRATION_ALLOW_WRITES=1 npm run test:integration
```

<details>
<summary>Protecciones de la suite de integración</summary>

La suite escribe y borra filas, así que debe apuntar a una rama desechable de
Neon con las migraciones aplicadas, de preferencia con la cadena de conexión
directa (sin `-pooler`). Sin `INTEGRATION_DATABASE_URL` se omite. La ejecución
falla a propósito si falta `INTEGRATION_ALLOW_WRITES=1`, si la URL es igual a
`DATABASE_URL` o si el host o el nombre de la base contienen `prod`. Los
archivos se simulan en memoria. Como la auditoría es de solo inserción, los
estudiantes que enviaron solicitudes quedan en la rama después de cada corrida.

</details>

## Cómo se construyó

Cada funcionalidad se desarrolló como un cambio de
[OpenSpec](openspec/): propuesta, especificación, diseño y tareas, y después
la implementación guiada por pruebas. Los requisitos están escritos en
notación EARS en [`docs/requirements.md`](docs/requirements.md), y
[`docs/roadmap.md`](docs/roadmap.md) indica qué requisitos cubre cada cambio.

## Autores

Tesis de la carrera de Ingeniería en Sistemas de Información.

- **Armando Nicolás Alguera Arróliga** · [@x8ar](https://github.com/x8ar)
- **Josué David Cano Medina** · [@Josuedcm03](https://github.com/Josuedcm03)

Docente: Dr. Carlos Alexander Mendoza Jacomino.

<br>

<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/fia-logo-dark.png">
  <img src="docs/assets/readme/fia-logo-light.png" alt="Universidad Americana, Facultad de Ingeniería y Arquitectura" width="300">
</picture>
<br><br>
<sub><em>Desarrollo de un Sistema Web para la Gestión y Validación de Justificaciones de Inasistencia<br>
en la Facultad de Ingeniería y Arquitectura de la Universidad Americana</em><br>
Managua, Nicaragua · 2026</sub>
</div>
