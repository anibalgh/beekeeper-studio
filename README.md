# Beekeeper Studio — DarkSite-X (Completa)

> **Fork DarkSite-X — versión 6.3.6** (`DarkSite-X (Completa)`).
>
> Edición enfocada en ofrecer todas las capacidades de Beekeeper Studio sin restricciones de licencia, reemplazando los workspaces en la nube por **workspaces locales respaldados por Git** y automatizando la generación de binarios propios.

---

## Visión y diferencias respecto a upstream

- **Edición desbloqueada (`UNLOCKED_EDITION`)**: todas las funcionalidades avanzadas (bases de datos comerciales, importación/exportación, backup/restore, visor JSON en barra lateral, edición de datos en grilla, AI Shell / ER Diagram) funcionan sin licencia, sin avisos de prueba (*trial*), sin paneles de *upgrade* y sin entradas de licencia en los menús.
- **Git Workspaces multi-repositorio (en lugar de Cloud Workspaces)**:
  - La pestaña **Git Scripts** permite abrir o inicializar uno o varios repositorios Git locales (con selector de repositorio activo y persistencia entre sesiones).
  - Los **grupos** corresponden a directorios y los **scripts** a archivos dentro del repo.
  - Cada operación (`create`, `save` con `Ctrl+S` o mensaje de commit personalizado, `rename`, `delete`, `renameGroup`, `deleteGroup`) realiza commit local automático respetando `user.name` y `user.email` configurados en Git.
  - Incluye `fetch` y `pull --ff-only`, `push` delegando credenciales al Git del sistema (`credential helper` / `ssh-agent`), auto-refresh al enfocar la ventana y cierre limpio de pestañas vinculadas al cerrar un repositorio.
- **Sin auto-update de upstream**: la actualización automática está deshabilitada para que los binarios oficiales no sobrescriban el build propio.
- **Pipeline de releases propio (`publicar`)**: cualquier push a `master` cuyo commit head contenga la palabra `publicar` dispara [.github/workflows/publicar-release.yml](.github/workflows/publicar-release.yml) y publica los instaladores en GitHub Releases bajo el tag `publicar-<short-sha>`.
- **Gate de regresión en CI**: cada push a `master` ejecuta la verificación headless [.github/workflows/unlocked-edition-gate.yml](.github/workflows/unlocked-edition-gate.yml).

Documentación técnica interna: [UNLOCKED-EDITION-PLAN.md](UNLOCKED-EDITION-PLAN.md), [GIT-WORKSPACES-DESIGN.md](GIT-WORKSPACES-DESIGN.md), [MULTI-REPO-GIT-WORKSPACES-DESIGN.md](MULTI-REPO-GIT-WORKSPACES-DESIGN.md) y [AGENTS.md](AGENTS.md).

---

## Características principales

- Multiplataforma: Linux, Windows y macOS (Electron + Vue 2 + TypeScript).
- Editor SQL con autocompletado, resaltado de sintaxis y múltiples pestañas.
- Grilla de resultados con ordenamiento, filtrado, edición directa de celdas y vista JSON.
- Importación/exportación de datos, respaldo/restauración de bases de datos y gestión de plugins.
- Historial de consultas ejecutadas y workspaces de scripts versionados con Git.

### Bases de datos soportadas (todas habilitadas)

PostgreSQL, MySQL, SQLite, SQL Server, Amazon Redshift, CockroachDB, MariaDB, TiDB, Google BigQuery, Redis, GreengageDB, Oracle Database, Cassandra, ScyllaDB, Firebird, LibSQL/Turso, ClickHouse, DuckDB, SQL Anywhere, MongoDB, Trino / Presto, SurrealDB, DynamoDB (Beta) y Snowflake.

---

## Desarrollo local: clonar, compilar y ejecutar

### Requisitos previos

- **Git**
- **Node.js 24** y **pnpm 12** (definidos en [mise.toml](mise.toml))
- Recomendado: [mise](https://mise.jdx.dev/) para instalar exactamente las versiones fijadas.
- Para compilar dependencias nativas: herramientas de compilación C/C++ del sistema (`build-essential` / `gcc` / `make` / `python3` en Linux; Visual Studio Build Tools en Windows; Xcode Command Line Tools en macOS).

### 1. Clonar el repositorio e instalar dependencias

```bash
git clone git@github.com:anibalgh/beekeeper-studio.git beekeeper-studio
cd beekeeper-studio

# (Opcional) Agregar upstream para sincronizar cambios base
git remote add upstream git@github.com:beekeeper-studio/beekeeper-studio.git

# Instalar toolchain (Node 24 + pnpm 12) si usas mise
mise install

# Instalar dependencias del monorepo
pnpm install

# Compilar @beekeeperstudio/ui-kit (requerido antes de tests o builds de studio)
pnpm lib:build
```

### 2. Compilar el proyecto

```bash
# Compilar ui-kit + proceso main (ESBuild) + renderer (Vite)
cd apps/studio
pnpm build
```

Comandos útiles de verificación desde la raíz:

```bash
pnpm test:unit   # Tests unitarios (studio + ui-kit) dentro de Electron
pnpm vitest:ci   # Tests de integración sin Docker
pnpm all:lint    # ESLint en todo studio
```

### 3. Ejecutar la aplicación

**Modo desarrollo (con hot-reload en el puerto `3003`):**

```bash
pnpm bks:dev
```

**Ejecutar el build compilado (`apps/studio/dist/main.js`):**

```bash
cd apps/studio
pnpm build
pnpm electron dist/main.js
```

---

## Generar binarios localmente por plataforma

La aplicación usa módulos nativos C/C++ (`.node` compilados para la ABI de Electron) y herramientas de empaquetado específicas de cada sistema operativo, por lo que **cada plataforma debe empaquetarse en su propio sistema operativo**. Todos los artefactos generados se guardan en `apps/studio/dist_electron/`.

### Linux (`.AppImage`, `.deb`, `.rpm`)

Desde la raíz del repositorio:

```bash
# Genera AppImage, deb y rpm (usa BKS_LINUX_TARGETS=appimage,deb,rpm)
pnpm bks:build
```

Si quieres generar solo un formato específico (por ejemplo, únicamente AppImage sin requerir `rpmbuild` / `dpkg`):

```bash
BKS_LINUX_TARGETS=appimage pnpm -F beekeeper-studio electron:build --linux
```

> **Nota para `.rpm`**: asegúrate de tener instalado `rpm` / `rpmbuild` en el sistema (`sudo dnf install rpm-build` en Fedora/Nobara o `sudo apt-get install rpm` en Debian/Ubuntu).

### Windows (`.exe` NSIS)

En Windows (PowerShell o terminal con Node 24, pnpm 12 y Build Tools):

```powershell
pnpm install
pnpm lib:build
pnpm -F beekeeper-studio electron:build --win nsis
```

- **Sin certificado**: genera el instalador sin firma.
- **Con certificado de firma**: exporta `WIN_CSC_LINK` (ruta o base64 del `.pfx`/`.p12`) y `WIN_CSC_KEY_PASSWORD` antes de ejecutar el build.

### macOS (`.dmg` / `.zip`)

Debe ejecutarse en un **Mac físico** (Apple Silicon `arm64` o Intel `x64`) con Xcode Command Line Tools (`xcode-select --install`):

```bash
pnpm install
pnpm lib:build

# Build sin firma ni notarización de Apple
BKS_MAC_NO_NOTARIZE=1 pnpm -F beekeeper-studio electron:build --mac
```

- Si cuentas con certificado de Apple Developer y credenciales de notarización configuradas, omite `BKS_MAC_NO_NOTARIZE=1`.
- Para abrir un `.app` sin firmar en macOS por primera vez: clic derecho → *Abrir*, o ejecutar `xattr -cr "/Applications/Beekeeper Studio.app"`.

### Releases automáticos vía GitHub Actions

Al hacer push a `master` de un commit cuyo mensaje incluya la palabra `publicar`:

1. Se construyen automáticamente los binarios de **Windows (NSIS)** y **Linux (AppImage, `.deb`, `.rpm`)**.
2. Se publican como release en GitHub bajo el tag `publicar-<short-sha>`.
3. *macOS en CI*: actualmente deshabilitado porque el plan del repositorio en GitHub no asigna runners `macos-latest`; para automatizarlo se requiere conectar un runner `self-hosted` de macOS.

---

## Sincronización con upstream (`beekeeper-studio/beekeeper-studio`)

Para traer nuevas versiones o correcciones del repositorio original sin sobrescribir la edición desbloqueada ni los Git Workspaces (skill para agentes/IA disponible en [.claude/skills/sync-upstream/SKILL.md](.claude/skills/sync-upstream/SKILL.md)):

1. **Usar `merge` en rama temporal (nunca `rebase` sobre `master`)**, preferiblemente apuntando a un tag estable (`vX.Y.Z`):
   ```bash
   git fetch upstream --tags
   git checkout -b sync/upstream-vX.Y.Z master
   git merge --no-ff vX.Y.Z
   ```
2. **Revisar puntos sensibles al resolver conflictos**:
   - **Licencia y menú**: `LicenseKey.ts`, `licenseHandlers.ts`, `edition.ts`, `update_manager.ts`, `MenuBuilder.ts`, `NativeMenuActionHandlers.ts` (asegurar que nuevos gates o entradas de menú respeten `UNLOCKED_EDITION`).
   - **Enganches de Git Workspaces y retiro de Cloud**: `App.vue`, `CoreTabs.vue`, `TabQueryEditor.vue`, `TransportOpenTab.ts`, `AppEvent.ts`, `GlobalSidebar.vue`, `ConnectionSidebar.vue`, `ConnectionInterface.vue`.
   - **Configuración, scripts y CI**: conservar `officialDisabled = false` en `apps/studio/default.config.ini` (regenerar tipos con `pnpm bks:config:build` si cambia), `LC_ALL=en_US.UTF-8` en `test:unit`, `BKS_LINUX_TARGETS`, `BKS_MAC_NO_NOTARIZE` y los workflows en `.github/workflows/`.
3. **Validar todo antes de integrar a `master`**:
   ```bash
   pnpm install && pnpm lib:build
   pnpm test:unit
   pnpm all:lint
   bash bin/check-for-src-commercial.sh && bash bin/check-for-console-logs.sh && bash bin/check-for-electron-log-imports.sh && bash bin/check-lodash.sh && bash bin/check-for-only-tests.sh
   cd apps/studio && pnpm build
   xvfb-run -a node scripts/unlocked-edition-check.mjs
   xvfb-run -a node scripts/git-workspaces-e2e.mjs
   ```
4. **Integrar a `master`** una vez que los tests unitarios, lint, guards y ambos E2E headless estén en verde:
   ```bash
   git checkout master
   git merge --no-ff sync/upstream-vX.Y.Z
   git push origin master
   ```

---

## Licencias y atribuciones

- El código comunitario base de Beekeeper Studio se distribuye bajo **GPLv3** ([LICENSE.md](LICENSE.md)); los componentes bajo `src-commercial/` pertenecen a su licencia comercial original ([LICENSE-COMMERCIAL.md](LICENSE-COMMERCIAL.md)).
- Activos de terceros e íconos acreditados en [ATTRIBUTIONS.md](ATTRIBUTIONS.md).
- Beekeeper Studio nació originalmente como un fork de [Sqlectron-core](https://github.com/sqlectron/sqlectron-core) (licencia MIT, Copyright © 2015 The SQLECTRON Team).
