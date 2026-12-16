# Unlocked Edition — Plan de implementación (Opción A)

Plan operativo tarea por tarea para que un build propio funcione al 100% con las características ultimate sin licencia. Análisis de referencia: `UNLOCKED-EDITION-ANALYSIS.md`.

## Protocolo de reanudación (leer esto primero en cada sesión nueva)

1. Leer este archivo completo + `AGENTS.md`.
2. El **estado vive en los checkboxes** de este documento y en `git log` (convención de mensaje: `plan(T<id>): <resumen>`). La última tarea con checkbox marcado es el punto de retoma; continuar con la primera `[ ]`.
3. Al terminar cada tarea: correr sus comandos de verificación, **marcar su checkbox en este archivo**, y commitear código + este archivo juntos (un commit por tarea).
4. Tareas pequeñas a propósito: cada una cabe en una sesión. No saltarse las verificaciones.

## Convenciones

- Comandos desde la raíz salvo indicación; tests unitarios vía scripts del package (vitest corre dentro de Electron — nunca `npx vitest` pelado).
- Suite focal de licencias (usar tras cada tarea que toque el sistema):
  `cd apps/studio && pnpm test:unit tests/vitest/unit/common/appdb/models/license.spec.ts tests/vitest/unit/handlers/licenseHandlers.spec.ts tests/vitest/unit/store/LicenseModule.spec.ts tests/vitest/unit/store/LicenseModuleTrialEnd.spec.ts tests/vitest/unit/components/AppLicenseExpiry.spec.ts tests/vitest/unit/components/license/TrialEndedModal.spec.ts tests/vitest/unit/backend/lib/OfflineLicense.spec.js`
- Prerequisito de entorno: `pnpm install` + `pnpm lib:build` en la raíz.
- Commit por tarea incluyendo el checkbox actualizado. Push a `origin` (fork) al terminar cada sección o cuando el usuario lo pida.

---

## Estado

- [x] T0.1 Entorno base instalado y specs de licencia en verde — *2026-12-14*
- [x] T0.2 Documentos de análisis y plan — *2026-12-14*
- [x] T1.1 `keysToStatus()` fuerza ultimate con key sintetizada — *2026-12-14, focal 76/76*
- [x] T1.2 No crear la TrialLicense automática al arrancar — *2026-12-14, focal 77/77*
- [x] T2.1 Auditoría de superficies residuales (settings/licencia, copos sueltos) — *2026-12-14, todo auto-invocado, sin cambios*
- [x] T2.2 Verificación headless del renderer — *2026-12-15: 0 notys/menciones de trial en primer arranque, título limpio, picker 27 tipos sin locks, conexión SQLite + query + grid OK, 0 upgrade-panels, "Edit Data" visible en footer (screenshot)*
- [x] T3.1 Deshabilitar auto-update del binario propio — *2026-12-15, updateManager.spec 84/84 (focal+1), headless verde*
- [x] T4.1 Suite focal + unit completa en verde — *2026-12-15: 4073/4077; los 4 failures de TableLength.spec son pre-existentes (locale es_CR formatea "1 234" vs "1,234"), idénticos en upstream prístino 2a205d248. Fix colateral de menuBuilder.spec en efa4bbc21*
- [x] T4.2 Verificación headless end-to-end — *2026-12-15: A/B con flag on/off prueba que el parche invierte el gating (trial noty solo con flag off; picker/título/queries/edit-data solo con flag on). Dropdown de plugins muestra "No Plugins…" IGUAL en ambas ediciones → es config de plugin system (officialDisabled=true en default.config.ini), no un gate de licencia; pre-existente, fuera de alcance*
- [x] T4.3 Build AppImage + smoke — *2026-12-15: `dist_electron/Beekeeper Studio-6.3.5.AppImage` (349M) construido; smoke headless: app arranca (8 procesos Electron), sin crash*
- [x] T5.x Git workspaces reemplazando Cloud workspaces (sección 5, al final) — *2026-12-15: completa (T5.1–T5.7). GitWorkspaceService + handlers IPC + módulo Vuex + GitWorkspaceTree + tabs file-backed; cloud retirado de la UI; e2e headless verde; suite unit 4121/4126*
- [x] Sección 7 — Multi-repo git workspaces (2026-12-16): completa (T7.1–T7.6). Módulo Vuex multi-repo (openOrder/repos/activeRepoPath, repoPath explícito), identidad de pestaña (gitRepoPath, gitPath), selector de repo + estado de árbol por repo, persistencia entre sesiones con poda de paths muertos; suite 4150 passed, e2e git y unlocked-check verdes
- [x] Sección 8 — macOS en CI: **bloqueado por el plan del repo** (run 49822593556: pata macOS cancelled en cola ~16 min y job `release` skipped como consecuencia); pata revertida; documentado en workflow + README EN/ES; requiere runner self-hosted para reabrir
- [x] Sección 9 — Firma Windows: wiring preparado (passthrough `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD` en ambos workflows); se activará sola con certificado comprado (T9.2 futuro)
- [x] Sección 10 — Correcciones y deuda técnica (T10.1–T10.4): `ahead`/`behind` invertidos en `GitWorkspaceService`, fallback real de autor git, guard `repoPath` en `TabQueryEditor`, `LC_ALL=en_US.UTF-8` en `test:unit` + script `typecheck` — *2026-12-16*
- [x] Sección 11 — Mejoras funcionales y UX en Git Workspaces (T11.1–T11.4): `fetch`/`pull` desde servicio y UI, crear/eliminar grupos desde el árbol, mensaje de commit opcional/editable + cierre/aviso de tabs al cerrar repo, refresh on-focus — *2026-12-16*
- [x] Sección 12 — Tipografía configurable (T12.1–T12.3): perfil independiente para aplicativo/componentes (`appFontFamily`, `appFontSize`) y para query/resultados/panel izquierdo (`workspaceFontFamily`, `editorFontSize`) + UI en `ConfigModal` — *2026-12-16*

---

## Sección 0 — Baseline

### T0.1 Entorno base ✅
- `pnpm install` y `pnpm lib:build` en la raíz.
- Correr la suite focal de licencias; debe estar **verde antes de tocar nada** (baseline).
- Commit: ninguno (solo prerequisite); anotar resultado aquí.

### T0.2 Documentos ✅
- Este plan + `UNLOCKED-EDITION-ANALYSIS.md` en la raíz (fuera de `docs/` para no tocar el build MkDocs strict).
- Commit: `plan(T0.2): unlocked-edition analysis and implementation plan`.

---

## Sección 1 — Parche core (proceso main)

### T1.1 `keysToStatus()` fuerza ultimate con key sintetizada

**Archivo**: `apps/studio/src/common/appdb/models/LicenseKey.ts` (+ spec).

**Diseño**:
- Renombrar el cuerpo actual a `computeKeysStatus(licenses)` (exportado, para tests y referencia).
- Nueva `keysToStatus(licenses)` pública con flag de módulo `UNLOCKED_EDITION = true`:
  - Si `!UNLOCKED_EDITION` → delega en compute (restaurar comportamiento stock = cambiar el flag a false).
  - Si el status computado ya es `ultimate && !isTrial` → devolverlo tal cual (licencia pagada u offline real conserva sus datos; clave: una TrialLicense vigente computa como ultimate y debe ser reemplazada, por eso el `!isTrial`).
  - Otro caso (0 rows / trial vigente o vencido / expirada) → forzar: `edition='ultimate'`, `condition=['Unlocked edition']`, y `license` = key sintetizada **in-memory** (no se guarda en DB): `licenseType:'PersonalLicense'`, email/key descriptivos, `validUntil`/`supportUntil` muy en el futuro, `maxAllowedAppRelease: null`.
- La key sintetizada debe satisfacer todo lector de `status.license` (`licenseDaysLeft`, LicenseInformation) sin NPE.

**Pasos**:
1. Refactor + flag + síntesis en LicenseKey.ts.
2. Spec `tests/vitest/unit/common/appdb/models/license.spec.ts`: los describe existentes pasan a probar `computeKeysStatus` (mismo comportamiento, cero churn); agregar un describe nuevo para `keysToStatus` forzado: 0 rows → ultimate+key sintetizada; trial vencido → ultimate; PersonalLicense vigente → se conserva intacta.
3. Suite focal verde.

**Aceptación**: `pnpm test:unit <suite focal>` verde; `license/getStatus` con DB vacía devuelve edition ultimate, isTrial false, license no-nulla.
**Commit**: `plan(T1.1): force ultimate edition in keysToStatus with synthesized key`.

### T1.2 No crear la TrialLicense automática al arrancar

**Archivos**: `apps/studio/src/handlers/licenseHandlers.ts` (+ spec `licenseHandlers.spec.ts`).

**Pasos**:
1. En el handler `license/startTrialIfNeverStarted`, short-circuit con el mismo flag `UNLOCKED_EDITION` (importado del model) → retorna `false` sin tocar DB. El dispatch desde LicenseModule.init queda igual. No tocar `license/createTrialLicense` ni el menú dev "switch license state" (caminos user/dev-initiated).
2. Spec: con flag puesto, no se crea row aunque la tabla esté vacía; spec del camino createTrialLicense intacto.
3. Suite focal verde.

**Aceptación**: arranque con appdb limpia → `license_keys` vacía; suite verde.
**Commit**: `plan(T1.2): skip automatic trial creation when edition is unlocked`.

---

## Sección 2 — Auditoría del renderer

### T2.1 Superficies residuales ✅

Revisar y decidir (dejar documentado en el commit si se cambia o se decide dejar):
1. Pestaña/sección de licencia en settings (`LicenseInformation`, `EnterLicenseModal` en `src/components/ultimate/`) — ¿queda accesible mostrando la key sintetizada? ¿ocultar entrada?
2. `ConnectionUpsellCard` / `UpgradeAlert` / `AiShellUpsell` / `JsonViewerSidebarUpsell` — confirmar por código que sus condiciones de montaje/mostrado dependen solo de getters ya invertidos (`!isUltimate || isTrial`, `isCommunity`).
3. `recordPaidFeatureUse` — dejar el bookkeeping (inofensivo) o silenciar; preferir dejar.
4. Sufijos del título de ventana en `store/index.ts updateWindowTitle` — confirmar que con ultimate+no-trial queda limpio.

**Aceptación**: lista de superficies con veredicto (auto-ok / parche mínimo); cambios si los hubiera + suite focal verde.
**Commit**: `plan(T2.1): audit residual license/upsell surfaces`.

#### Veredictos (auditoría 2026-12-14, solo lectura — sin cambios de código)

| Superficie | Mecanismo | Veredicto |
|---|---|---|
| JsonViewer upsell | `v-if="isCommunity"` (JsonViewer.vue:68) | ✅ auto-oculto |
| TabPluginShell / AiShellUpsell | `showUpsell = isCommunity && bks-*` (TabPluginShell.vue:142) | ✅ auto-oculto |
| UpgradeRequiredModal | todos los emissores de `AppEvent.upgradeModal` (TabQueryEditor, ExportModal, forms de conexión, CoreTabs, WorkspaceSidebar, FavoriteList, NewWorkspaceButton, menú nativo) confluyen en `showModal()` que guarda `if (isCommunity)` — doble candado | ✅ nunca abre |
| ConnectionUpsellCard | padre: `v-if="!isUltimate \|\| isTrial"` (ConnectionInterface.vue:265) | ✅ auto-oculto |
| UpgradeAlert.vue | sin importers — componente muerto preexistente | ⚪ dejar (harmless) |
| EnterLicenseModal ("Manage License Keys") | renderizado siempre en App.vue, abierto desde menú; con edition desbloqueada muestra lista vacía + form | ✅ **dejar**: superficie legítima de gestión; si se registra una key real después, funciona y se muestra |
| recordPaidFeatureUse | bookkeeping local (no sale de la máquina) | ✅ dejar |
| updateWindowTitle | `isTrial && isUltimate` / `isCommunity` → ambos falsos con key sintetizada | ✅ título limpio |
| NotificationManager upsell toast | solo se contiene mientras `blockingDialog` está puesto (diálogos trial/lifetime, que no disparan) | ✅ auto |

### T2.2 Verificación headless del renderer

Lanzar la app headless (recipe AGENTS.md: build renderer+main, Playwright `_electron`, TEST_MODE=1, xvfb-run) y verificar con una appdb limpia:
1. Connection type picker muestra los 12 DBs premium **sin candado**.
2. Conectar SQLite → pestañas Import/Backup sin UpgradePanel; resultado editable.
3. Título de ventana sin "Free Version" ni "Free Trial".
4. Cero notys/modales de trial en el primer arranque.

**Aceptación**: los 4 checks observados (screenshots/logs en /tmp/opencode). Sin commit si no hay cambios; si aparece algo roto, fix mínimo + commit `plan(T2.2): <fix>`.

---

## Sección 3 — Empaquetado

### T3.1 Deshabilitar auto-update del binario propio

**Contexto**: `electron-updater` consume releases de upstream; un build modificado sería sobrescrito por la release oficial community.
**Pasos**:
1. Localizar el wiring del updater (handlers/menu: grep `checkForUpdates|autoUpdater|electron-updater` en `src/` y `src-commercial/`; hay vendors propios: `PickyMacUpdater`, themeHandlers, pluginHandlers).
2. Decidir mecanismo mínimo: deshabilitar la verificación automática + el item de menú "Check for Updates", o repuntar feed a un repo propio. Preferir deshabilitar (menos superficie).
3. Verificar build (`pnpm build:esbuild`) y spec/handler afectado si existe.

**Aceptación**: arranque del binario sin check automático; menú sin la entrada (o feed repuntado); build verde.
**Commit**: `plan(T3.1): disable automatic updates for self-built binaries`.

---

## Sección 4 — Verificación final

### T4.1 Suites en verde
- Focal de licencias + `pnpm test:unit` completa (studio) + ui-kit. Arreglar specs colaterales si las hay.
**Commit** (si hubo fixes): `plan(T4.1): fix collateral specs for unlocked edition`.

### T4.2 Verificación headless end-to-end
Repetir T2.2 sobre el **build de producción** (`pnpm build` en apps/studio) y additionally: export multi-tabla abre sin panel de upgrade; ER diagram / AI shell listan como plugins disponibles (sin key de modelo aún, solo que no estén gateados).

### T4.3 Build AppImage + smoke (opcional)
`cd apps/studio && pnpm electron:build --linux AppImage`; smoke con la skill `release-qa` o chequeo manual mínimo (abre, conecta SQLite, un premium DB en el picker).

---

## Sección 5 — Git workspaces reemplazando Cloud workspaces (último)

### Análisis de factibilidad

**Estado actual**: `IWorkspace { id, type: 'local'|'cloud', name, ... }` con `LocalWorkspace.id = -1`. Workspaces cloud viven en el módulo Vuex `credentials` (`WSWithClient[]`) y cada uno trae un `CloudClient` clonado por workspace que sincroniza contra el servicio hosted (controllers: Workspaces/Queries/QueryFolders/Connections/ConnectionFolders/Audits/UsedQueries/Memberships/AccessGrants/Plugins). Todas las tablas appdb están scopeadas por `workspaceId` (migración 20211007). UI: `WorkspaceSidebar`, account button cuando `workspaceId > 0`, DataManager usa scope `local` vs workspace.

**Diseño propuesto — workspace tipo Git**:
- El usuario elige/abre un **directorio de repo Git** (diálogo nativo) → queda registrado como workspace de trabajo con `type: 'git'` (o reemplazando la noción cloud en la UI).
- **Grupos = directorios** del repo; **scripts = archivos** (`.sql` u otros texto) dentro.
- Operaciones: listar árbol (grupos+archivos); abrir script → pestaña enlazada al archivo; **guardar** escribe + `git add` + commit ("Update <path>"); **nuevo** crea archivo en el grupo elegido + commit ("Add <group>/<name>"); **eliminar/borrar durante el trabajo** → `git rm`/delete + commit ("Delete <path>"). Renombres detectados vía `git status`.
- Commit local siempre; `git push` opcional (credential helper del usuario) — "enviar un commit para subir los archivos" se satisface con add+commit y, si hay remote configurado, push.
- **Implementación**: proceso main tiene Node completo → servicio `GitWorkspaceService` en `src/backend/` usando `child_process` contra el binario `git` (cero deps nuevas; alternativa simple-git si hiciera falta plumbing fino). Renderer: módulo Vuex `gitWorkspaces` + UI sobre WorkspaceSidebar/picker.
- **Riesgos**: concurrencia (dos ventanas commiteando — serializar con una cola en main), repos grandes (listado lazy por directorio), archivos binarios/no-texto (tratar como opacos: abrir solo si es texto), credenciales de push (delegar al git del sistema).

**Tareas** (desglosar al llegar; cada una pequeña):
- [x] T5.1 Diseño fino: contrato `IGitWorkspaceService` + mapeo sobre las superficies que hoy consumen `cloudClient` para queries/tabs (investigar QueriesController/UsedQueriesController y TabModule) — documento de diseño en el commit. *2026-12-15: `GIT-WORKSPACES-DESIGN.md` (e9aa0c732): contrato IPC `gitWorkspace/*`, grupos=dirs, cola serializada en utility process, ids git negativos, retiro cloud solo de UI*
- [x] T5.2 `GitWorkspaceService` en main (init/open repo, listTree, readFile, writeFile, deleteFile, status, commit, push opcional) con cola de serialización + specs unit con repos temporales. *2026-12-15: `src/backend/lib/git/GitWorkspaceService.ts` + spec 20/20; bugs corregidos: promisify execFile resuelve {stdout,stderr}; primer push usa `push -u origin HEAD`; default de writeFile distingue Add/Update*
- [x] T5.3 IPC handlers + módulo Vuex `gitWorkspaces` (estado: repo path, grupos, archivos, dirty). *2026-12-15: `src/handlers/gitWorkspaceHandlers.ts` (11 handlers `gitWorkspace/*`, registry module-level por repoPath — un utility process compartido da serialización cross-ventana), módulo Vuex `GitWorkspacesModule` (status/repoPath/branch/remote/dirty/ahead/behind/tree/error; ops re-frescan árbol), specs 15/15; `currentBranch` usa `symbolic-ref` (funciona en HEAD no nacido)*
- [x] T5.4 UI: picker de carpeta nativo, entrada "Git repository" en el sidebar de workspaces, árbol grupos/scripts con acciones nuevo/renombrar/eliminar + commit message por operación. *2026-12-15: `GitWorkspaceTree.vue` (filas aplanadas, lazy-load por grupo, input inline nuevo/renombrar, menú contexto, push/close, badge branch/dirty/ahead-behind); entrada en el rail GlobalSidebar (pestaña "git") en vez del blob rail de WorkspaceSidebar — éste solo se renderiza en la pantalla de conexión y los repos git no atan a una conexión; mensajes de commit: defaults por operación del servicio (Add/Update/Delete/Rename); headless: gitTabWorks=true; specs componente 13/13*
- [x] T5.5 Integración editor: abrir script → pestaña file-backed; save = escribir+commit; indicador dirty/sincronizado. *2026-12-15: pestaña query con `context.gitPath`; `matches()` dedupe por path; TabQueryEditor: computed gitFilePath, dirty = texto vs contenido del archivo, Ctrl+S/Save → writeFile+commit, carga asíncrona del archivo al abrir; e2e headless completo (abrir repo, crear, editar+Ctrl+S=commit, push a bare remote, borrar, cerrar) en verde*
- [x] T5.6 Retirar paths cloud de la UI (WorkspaceSidebar account, canAccessCloudWorkspaces gates) dejando LocalWorkspace + Git. *2026-12-15: retirado `<workspace-sidebar/>` del ConnectionSidebar, `<core-account-button>` del GlobalSidebar y el dispatch `credentials/load` del mount de ConnectionInterface (cero llamadas cloud en la pantalla de conexión); gates `isCloud`/`canAccessCloudWorkspaces` quedan inertes (workspaceId siempre -1); componentes cloud conservados como código muerto; headless: conexión limpia + e2e git verde*
- [x] T5.7 Verificación: specs + headless (crear repo temporal en /tmp, crear grupo, agregar script, editar, borrar, ver commits con `git log`). *2026-12-15: e2e headless (`apps/studio/scripts/git-workspaces-e2e.mjs`) en verde: SQLite connect, abrir repo, crear script + grupo anidado (commit por operación), lazy-expand del grupo, editar+Ctrl+S=commit, push a bare remote, borrar ambos, cerrar; suite unit 4121/4126; headless unlocked-check sin regresión*

---

## Sección 6 — Pendientes post-plan (orden recomendado 2026-12-15)

Tareas manejables, una por commit, cada una verificada antes de marcarla. Orden: fricción → identidad → paridad funcional → pulido UX → red de regresión → limpieza.

- [x] T6.1 Exit code local de `pnpm bks:build`: targets linux por env (`BKS_LINUX_TARGETS`) con default intacto; el script raíz fija `appimage,deb` en local. Verificación: `pnpm bks:build` sale 0 y produce AppImage. *2026-12-15: `electron-builder-config.js` lee `BKS_LINUX_TARGETS` (default = lista completa); script raíz `bks:build` fija `appimage,deb`; build local EXIT 0 + AppImage 365M, 0 errores snap/flatpak*
- [x] T6.2 Bump de versión del fork (6.3.5 → 6.3.6) para distinguir binarios/releases del fork sin romper checks `gte` de plugins. Verificación: version en package.json + nombre de assets del próximo release @doci. *2026-12-15: `apps/studio/package.json` 6.3.6; `pnpm install --frozen-lockfile` OK (lockfile no versiona el workspace); build local produce `Beekeeper Studio-6.3.6.AppImage`*
- [x] T6.3 Activar plugins oficiales (`officialDisabled = false` en default.config.ini; regenerar tipos). Verificación headless: dropdown de pestañas lista AI shell / ER diagram y abren. *2026-12-15: ini cambiado + tipos regenerados (sin diff). Hallazgo: los plugins bundled (AI Shell, ER Diagram) NO están gateados por `officialDisabled` (origin='bundled' lo evita); su carga depende de `isPluginLoadable` (minAppVersion ≤ appVersion), y TEST_MODE fuerza appVersion='0.0.0' → nunca cargan en runs TEST_MODE (artefacto pre-existente, idéntico en ambas ediciones; f_plugins del check es informativo, no parte del verdict). El efecto real de officialDisabled=false es habilitar el fetch del registry oficial (verificado: entries official cargan en el store). Verificado en el binario empaquetado (producción, appVersion 6.3.6, HOME aislado): AI Shell abre como tab con contenido; ER Diagram abre como tab con UI renderizada (controles zoom) vía Tools → Open ER Diagram. Tests: config unit 12/12, plugins integration 57/57*
- [x] T6.4 Renombrar grupos desde el árbol git (menú contexto + input inline reusado; método de servicio + specs). Verificación: specs de servicio/componente + e2e git. *2026-12-15: `renameGroup` en servicio (guard `ls-files`: solo commitea contenido trackeado; grupo vacío/no trackeado = move fs sin commit), handler IPC, acción Vuex, menú contexto de grupos + input inline (`rename-group`) + `relocateSubtreeState` (remapa expandedDirs/dirListings/selectedFile). Specs: service 5 nuevos, module, component 3 nuevos — 56/56 verdes. E2E git: groupRenamedOnDisk + commit "Rename group grp → grp2" + push al remote* 
- [x] T6.5 Gate de regresión en CI: workflow que corre `scripts/unlocked-edition-check.mjs` en cada push a master (xvfb headless); el script sale 1 si algún verdict es falso. Verificación: run verde en GitHub. *2026-12-15: `.github/workflows/unlocked-edition-gate.yml` (push→master; mise+cache node_modules con key idéntica a doci-release; build de bundles; xvfb-run; artefactos de shots+results 7d; concurrency cancel-in-progress). Script: exit 1 en verdicts falsos (verificado local: 0 con 9/9 verdaderos, 1 con queryWorks forzado a falso). Runs en GitHub: los 2 primeros fallaron por `tee /tmp/opencode/...` (dir inexistente en runners frescos; pipefail → exit 1 pese a verdicts todos verdaderos); fix `mkdir -p` (e17b9f532) → run 49660862404 verde (2m21s)* 
- [x] T6.6 Eliminar componentes cloud muertos con cero imports vivos (WorkspaceSidebar, NewWorkspaceButton, AccountStatusButton, CoreAccountButton). Verificación: suite unit completa + build + headless. Store modules y lib/cloud se conservan (getters vivos). *2026-12-15: 4 componentes borrados (cero referencias externas confirmadas; los borrados quedaron en el commit 6a3438e63 junto al rename de triggers). Suite: 4131 passed + 4 failed pre-existentes de locale (TableLength.spec espera formato en-US; esta máquina tiene LANG=es_CR.utf8 → agrupación con espacios; con LC_ALL=en_US.UTF-8 pasan 8/8) + 1 todo. Build EXIT 0 + AppImage 6.3.6; headless check 9/9 verdicts; 5 guard scripts OK*

### Ideas diferidas (fuera del alcance implementable ahora)

- ~~Multi-repo por ventana en git workspaces~~ → **completado (Sección 7, 2026-12-16)**.
- Firma de código Windows: requiere certificado de compra → Sección 9 (wiring preparado, sin certificado no se verifica end-to-end).
- ~~Binarios macOS en CI del fork~~ → **Sección 8** (repo público → runners macOS de GitHub son gratuitos; pata macos-latest sin firmar en publicar-release.yml).

---

## Sección 7 — Multi-repo git workspaces (2026-12-16)

Diseño fino: `MULTI-REPO-GIT-WORKSPACES-DESIGN.md`. Backend sin cambios (el registry IPC ya es multi-repo); el trabajo es estado del módulo Vuex, identidad de pestañas compuesta, selector de repo en la UI y persistencia entre sesiones.

- [x] T7.1 Diseño fino del multi-repo — *2026-12-16: `MULTI-REPO-GIT-WORKSPACES-DESIGN.md` (decisiones D1–D5: estado colección + openOrder, acciones con repoPath explícito, selector de repo con estado local claveado por repo, identidad de pestaña (gitRepoPath, gitPath), persistencia user_setting `gitWorkspace.openRepos`)*
- [x] T7.2 Módulo Vuex multi-repo: `GitWorkspacesState` → `{ openOrder, repos: Record<string, GitRepoState>, activeRepoPath }`; acciones con `repoPath` explícito; getters `activeRepo`/`openRepos`; specs del módulo actualizados + specs nuevos de multi-repo. Commit: `plan(T7.2): multi-repo git workspace state` — *2026-12-16: módulo reescrito (openOrder explícito, setRepoOpened mergea re-opens, setActive async); GitWorkspaceTree.vue adaptado a getters + repoPath explícito (selector llega en T7.4); specs focal 62/62*
- [x] T7.3 Identidad de pestañas compuesta: `AppEvent.openGitFile` payload `{repoPath, relPath}`; `CoreTabs.openGitFile`; `TransportOpenTab.matches()` por (gitRepoPath, gitPath); `TabQueryEditor` gitRepoPath en save/load. Commit: `plan(T7.3): tab identity (repoPath, relPath)` — *2026-12-16: interfaz `GitTabContext` en TransportOpenTab; matches() compara el par (repo, path) con fallback null para pestañas legacy; TabQueryEditor save/load con repoPath explícito; specs +4 git identity, 52/52 focal*
- [x] T7.4 UI: selector de repo en `GitWorkspaceTree.vue` + estado local de árbol claveado por repo + specs de componente; extensión de `scripts/git-workspaces-e2e.mjs` (dos repos abiertos a la vez, edits en ambos, commits en el repo correcto). Commit: `plan(T7.4): repo selector UI + e2e two repos` — *2026-12-16: select de repos (label basename + ● dirty), botón "Open repository…" en acciones del heading (añade repos con ≥1 abierto), watcher repoPath guarda/restaura expandedDirs+dirListings+selectedFile por repo; specs 20/20 componente (+4 multi-repo); e2e verde: multiRepoOptions=2, commits aislados por repo, filas del árbol aisladas, cierre secuencial; build+e2e headless OK*
- [x] T7.5 Persistencia entre sesiones: clave `user_setting` `gitWorkspace.openRepos` (JSON array), write en open/close, restore al arrancar con poda de paths muertos. Commit: `plan(T7.5): persist open git repos across sessions` — *2026-12-16: acciones `persistOpenRepos` (best-effort, @bksLogger) y `restore` (reabre tolerando fallos, poda la lista persistida, activa el primero); dispatch en App.vue mounted; specs módulo 26/26 (persist order, restore, prune, corrupt setting, no-op); verificación real: script desechable con doble arranque de la app → PERSISTENCE_OK (phase1 abre repo, phase2 lo restaura tras reinicio, cleanup deja lista vacía)*
- [x] T7.6 Verificación final: suite unit completa + e2e git + `scripts/unlocked-edition-check.mjs` headless; actualizar este plan. Commit: `plan(T7.6): multi-repo verification` — *2026-12-16: suite unit 4150 passed (4 TableLength pre-existentes de locale, idénticos a upstream); guards CI 5/5 OK; lint 0 errores; e2e git verde (multi-repo incluido); unlocked-check 9/9 verdicts; persistencia doble-arranque PERSISTENCE_OK*

---

## Sección 8 — Binarios macOS en CI del fork (2026-12-16): BLOQUEADO por runners

Repo público ≠ macOS gratis aquí: el plan del repo **no asigna runners macOS**. Evidencia dura (run `49822593556`, gatillado por 91f57071e): jobs ubuntu-22.04 y windows-2022 en success; `Build (macos-latest)` en cola desde 14:40:59 hasta 14:56:32 (~16 min) y **cancelled** sin runner asignado; y como el job `release` hace `needs: [detect, build]` (matriz entera), su skipped consequence bloqueó el release: con la pata en el matrix, el pipeline publicar no publica release alguno.

- [x] T8.1 Pata `macos-latest` en `publicar-release.yml` + gate de notarización por env + README EN/ES — *2026-12-16: implementada (91f57071e), run 49822593556 demostró que macOS nunca se asigna y que la pata encola bloquea el job `release`; **revertida** en 6600fa998 (matrix de vuelta a windows+ubuntu, comment del workflow documenta el bloqueo). El gate `BKS_MAC_NO_NOTARIZE` en `electron-builder-config.js` se conserva (default intacto; serviría si algún día hay runner macOS). Pipeline revertido verificado: run publicar 49827109956 success → release `publicar-6600fa9` con 4 assets (rpm 218M + deb 262M + AppImage 348M + exe 269M); además el build non-production del mismo sha (run 49827111955) success con sus 5 jobs*
- [x] T8.2 Smoke del .dmg en runner macOS — *2026-12-16: cerrado como diferido: requiere runner macOS self-hosted (o cambio de plan); sin runner no hay .dmg que smoke-ear. Reabrir solo con runner propio*

---

## Sección 9 — Firma de código Windows (wiring preparado, 2026-12-16)

El fork no tiene certificado comprado: la firma no se puede verificar end-to-end. Lo que sí se prepara es el wiring para que la firma se active sola cuando exista un certificado, sin cambios de código:

- Contrato electron-builder (verificado en docs): `WIN_CSC_LINK` (ruta o base64 de `.pfx`/`.p12`; fallback `CSC_LINK`) + `WIN_CSC_KEY_PASSWORD` (fallback `CSC_KEY_PASSWORD`). Con secretos vacíos, electron-builder construye sin firmar (comportamiento actual).
- [x] T9.1 Passthrough de secretos en el step de Windows de `publicar-release.yml` y `studio-build-non-production.yml` + nota en README EN/ES. Verificación: YAML parsea y el próximo run publicar sigue produciendo el instalador sin firmar (secretos vacíos no rompen nada). Commit sin palabra gatillante. — *2026-12-16: wiring en ambos workflows (env `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD` desde secretos del repo; vacíos = build sin firmar, comportamiento actual); YAML parsea; nota README EN/ES; prueba a nivel de run queda para el próximo commit publicar*
- T9.2 (futuro, requiere certificado comprado): agregar secretos al repo, validar exe firmado (signtool / observador de Windows), documentar rotación de certificado.

---

## Sección 10 — Correcciones y deuda técnica

### [x] T10.1 Corregir `ahead`/`behind` invertidos en `GitWorkspaceService.status()`
- **Archivo**: `apps/studio/src/backend/lib/git/GitWorkspaceService.ts` (+ `GitWorkspaceService.spec.ts`).
- **Problema**: `git rev-list --count --left-right @{upstream}...HEAD` emite `<behind>\t<ahead>`, pero el parser asigna la primera columna a `ahead` y la segunda a `behind`.
- **Pasos**:
  1. Invertir la asignación: `const [behindStr, aheadStr] = counts.trim().split("\t")`.
  2. Agregar spec con repo + bare remote divergido (ej. 2 commits locales sin push, 1 commit remoto sin pull) verificando `ahead === 2` y `behind === 1`.
- **Verificación**: `cd apps/studio && pnpm test:unit tests/vitest/unit/backend/lib/git/GitWorkspaceService.spec.ts`.
- **Commit**: `plan(T10.1): fix swapped ahead/behind counts in GitWorkspaceService.status`.

### [x] T10.2 Fallback real de autor git en `GitWorkspaceService.commit()`
- **Archivo**: `apps/studio/src/backend/lib/git/GitWorkspaceService.ts` (+ `GitWorkspaceService.spec.ts`).
- **Problema**: el constructor fija `DEFAULT_USER_NAME`/`DEFAULT_USER_EMAIL` y `commit()` pasa `-c user.name=... -c user.email=...` siempre, sobrescribiendo la identidad configurada del usuario en `.git/config` o `~/.gitconfig`.
- **Pasos**:
  1. Si `options.userName`/`options.userEmail` vienen explícitos, usarlos. Si no, consultar `git config user.name` / `git config user.email` (con `allowFailure: true`) y solo pasar `-c` con los defaults cuando falten.
  2. Agregar specs: repo con `user.name`/`user.email` locales conserva su autor en el commit; repo sin config usa el fallback `"Beekeeper Studio"`.
- **Verificación**: `cd apps/studio && pnpm test:unit tests/vitest/unit/backend/lib/git/GitWorkspaceService.spec.ts`.
- **Commit**: `plan(T10.2): respect repo/global git user config before falling back to default author`.

### [x] T10.3 Guard completo `(repoPath, relPath)` en `TabQueryEditor.loadGitFile()` + locale en `test:unit` + `typecheck`
- **Archivos**: `apps/studio/src/components/TabQueryEditor.vue`, `apps/studio/package.json`, `package.json`.
- **Pasos**:
  1. En `loadGitFile()`, capturar `const repoPath = this.gitRepoPath` antes del `await` y validar `if (this.gitRepoPath !== repoPath || this.gitFilePath !== relPath) return`.
  2. En `apps/studio/package.json`, fijar `LC_ALL=en_US.UTF-8` (vía `cross-env`) en `test:unit` para eliminar los 4 fallos pre-existentes de `TableLength.spec` bajo locales como `es_CR.utf8`.
  3. Agregar script `typecheck` (`tsc --noEmit`) en `apps/studio/package.json` y raíz (`pnpm all:typecheck` o `pnpm typecheck`) y verificar estado actual.
- **Verificación**: `pnpm test:unit` (0 fallos de locale) y `pnpm all:lint`.
- **Commit**: `plan(T10.3): guard gitRepoPath on tab load, pin test:unit locale, and add typecheck script`.

### [x] T10.4 Limpieza gradual de getters/módulos cloud residuales (opcional)
- **Resultado (auditoría 2026-12-16)**: `canAccessCloudWorkspaces` ya no tiene ningún consumidor en componentes UI (solo vive en el plumbing de `LicenseStatus`/`LicenseModule`). Se conserva intacto para no romper contratos de `LicenseStatus` ni specs existentes.
- **Archivos**: `apps/studio/src/store/index.ts`, `apps/studio/src/store/modules/CredentialsModule.ts`, referencias a `isCloud` / `cloudClient` fuera de `lib/cloud/`.
- **Pasos**: auditar usos vivos de `isCloud` / `cloudClient` / `canAccessCloudWorkspaces`; simplificar los que ya sean código muerto sin romper migraciones de `appdb`.
- **Verificación**: `pnpm test:unit`, `pnpm all:lint`, `bin/check-for-src-commercial.sh`, `scripts/unlocked-edition-check.mjs`.
- **Commit**: `plan(T10.4): decouple remaining dead cloud getters from active UI/store`.

---

## Sección 11 — Mejoras funcionales y UX en Git Workspaces

### [x] T11.1 `fetch()` y `pull()` en `GitWorkspaceService`, IPC, Vuex y UI
- **Archivos**: `GitWorkspaceService.ts`, `gitWorkspaceHandlers.ts`, `GitWorkspacesModule.ts`, `GitWorkspaceTree.vue` (+ specs).
- **Diseño**:
  - `fetch(repoPath)` actualiza refs remotas (`git fetch --prune`) y refresca `status` (para que `↓ behind` refleje commits remotos reales).
  - `pull(repoPath)` ejecuta `git pull --ff-only` (seguro: sin merge commits automáticos ni conflictos silenciosos; si diverge, devuelve error claro para resolverlo fuera o en terminal), luego refresca árbol y status.
  - UI: botón `cloud_download` ("Pull from origin") cuando `remote` existe (resaltado o con tooltip cuando `behind > 0`), más acción de refresh que opcionalmente haga `fetch`.
- **Verificación**: specs de servicio (pull ff-only, pull divergido falla limpio, fetch actualiza `behind`), módulo y componente; e2e git con bare remote.
- **Commit**: `plan(T11.1): add fetch and fast-forward pull support to git workspaces`.

### [x] T11.2 Gestión de grupos en `GitWorkspaceTree`: crear carpeta/grupo y eliminar grupo
- **Archivos**: `GitWorkspaceService.ts`, `gitWorkspaceHandlers.ts`, `GitWorkspacesModule.ts`, `GitWorkspaceTree.vue` (+ specs).
- **Diseño**:
  - `createGroup(relDir)`: crea el directorio en disco (`fs.mkdirSync(..., { recursive: true })`); git no trackea carpetas vacías, así que aparece inmediatamente en el árbol y se commitea al crear el primer archivo dentro.
  - `deleteGroup(relDir, message?)`: si contiene archivos trackeados, `git rm -rf -- <relDir>` + commit (`Delete group <relDir>`); si solo tiene contenido no trackeado o está vacío, elimina en disco sin commit. Confirmación en UI antes de borrar grupos no vacíos.
  - UI: botón/acción "New group" en el heading y en menú contexto de grupo, más "Delete group" en menú contexto.
- **Verificación**: specs servicio + componente + extensión de `scripts/git-workspaces-e2e.mjs`.
- **Commit**: `plan(T11.2): support creating and deleting groups in git workspace tree`.

### [x] T11.3 Mensaje de commit opcional en UI y manejo de pestañas al cerrar repo
- **Archivos**: `GitWorkspaceTree.vue`, `TabQueryEditor.vue`, `CoreTabs.vue` (+ specs).
- **Diseño**:
  - Permitir especificar mensaje de commit personalizado al guardar/crear (o mantener default rápido con opción "Commit with message…" / input discreto).
  - Al cerrar un repo desde `GitWorkspaceTree` (`closeRepo`), si hay pestañas `gitRepoPath === repoPath` abiertas: mostrar confirmación si alguna está dirty o cerrarlas/advertir de forma explícita en lugar de fallar recién al intentar guardar.
- **Verificación**: specs de componente/tabs + verificación headless.
- **Commit**: `plan(T11.3): optional commit message and clean tab handling on repo close`.

### [x] T11.4 Auto-refresh de árbol y status al enfocar la ventana
- **Archivos**: `GitWorkspaceTree.vue` / `App.vue` / `GitWorkspacesModule.ts` (+ specs).
- **Diseño**: al dispararse `window` `focus` (con debounce/throttle, ej. ≥2s) mientras hay repos abiertos y la pestaña git está activa (o para el repo activo), despachar `refreshStatus` + `refreshTree` para reflejar cambios hechos externamente en terminal/editor sin pulsar *Refresh* manual.
- **Verificación**: spec unitario con evento `focus` + prueba manual/headless modificando un archivo en disco.
- **Commit**: `plan(T11.4): refresh active git workspace status and tree on window focus`.

---

## Sección 12 — Tipografía configurable (Aplicativo vs Workspace)

### [x] T12.1 Migración de settings tipográficos e inyección de CSS variables en `App.vue`
- **Archivos**: `apps/studio/src/migration/20261216_add_typography_settings.js`, `apps/studio/src/migration/index.js`, `apps/studio/src/App.vue`.
- **Diseño**:
  - Nuevas claves en `user_setting`: `appFontFamily` (string, default `''`), `appFontSize` (int, default `14`), `workspaceFontFamily` (string, default `''`). Se reutiliza `editorFontSize` (int, default `14`) para el tamaño del workspace (sincronizado con `Ctrl+=`/`Ctrl+-`/`Ctrl+0`).
  - `App.vue` aplica sobre `.style-wrapper` `--font-family` (si `appFontFamily` no está vacío), `--font-size` (`${appFontSize}px`), `--editor-font-family` / `--workspace-font-family` (si `workspaceFontFamily` no está vacío) y `--editor-font-size` / `--workspace-font-size` (`${editorFontSize}px`), además de escalar `document.documentElement.style.fontSize` proporcionalmente (`appFontSize / 14 * 16px`) para que los `rem` globales escalen con la app.
- **Verificación**: migración + specs de `SettingStoreModule` / `App.vue` o helper tipográfico.
- **Commit**: `plan(T12.1): add typography settings migration and CSS variable wiring in App.vue`.

### [x] T12.2 Estilos de Panel Izquierdo y Resultados consumiendo variables de Workspace
- **Archivos**: `apps/studio/src/assets/styles/app/sidebar/sidebar.scss`, `apps/studio/src/assets/styles/app/vendor/tabulator.scss`.
- **Diseño**:
  - `.primary-sidebar` aplica `font-family: var(--workspace-font-family, var(--font-family))` y `font-size: var(--workspace-font-size, var(--font-size))`, ajustando tamaños internos que heredan de la raíz sin tocar `.material-icons`.
  - `.tabulator` aplica `font-family: var(--workspace-font-family, inherit)` y `font-size: var(--workspace-font-size, 1rem)`, usando `0.9em` / `1em` en celdas y encabezados para escalar con el tamaño configurado mientras conserva `.material-icons` intacto.
- **Verificación**: `cd apps/studio && pnpm build:vite` + inspección headless.
- **Commit**: `plan(T12.2): wire primary sidebar and tabulator results to workspace typography variables`.

### [x] T12.3 UI `TypographyConfig.vue` en `ConfigModal.vue` + specs
- **Archivos**: `apps/studio/src/components/common/modals/TypographyConfig.vue`, `apps/studio/src/components/common/modals/ConfigModal.vue`, spec unitario `tests/vitest/unit/components/common/modals/TypographyConfig.spec.ts`.
- **Diseño**:
  - Nueva página `Typography` en `ConfigModal` con dos secciones: **Application & Components** (`appFontFamily`, `appFontSize`) y **Query Editor, Results & Left Sidebar** (`workspaceFontFamily`, `editorFontSize`).
  - Selector de fuentes con lista curada + detección de fuentes locales (`window.queryLocalFonts()` con fallback silencioso) + entrada manual CSS `font-family`, selector numérico/slider de tamaño, vista previa en vivo y botón Reset por sección.
- **Verificación**: `pnpm test:unit`, `pnpm all:lint`, `pnpm build` y verificación headless en `ConfigModal`.
- **Commit**: `plan(T12.3): add Typography settings tab in ConfigModal with live preview`.

## Registro de ejecución

| Fecha | Tarea | Commit | Notas |
|---|---|---|---|
| 2026-12-14 | T0.1 | — | install + lib:build; baseline focal 72/72 |
| 2026-12-14 | T0.2 | 4b256cc09 | docs + puntero AGENTS.md |
| 2026-12-14 | T1.1 | 0b46ba103 | keysToStatus fuerza ultimate; focal 76/76 |
| 2026-12-14 | T1.2 | 8e090408b | sin trial automático; focal 77/77 |
| 2026-12-14 | T2.1 | 30ae5cab0 | auditoría read-only, veredictos en el plan |
| 2026-12-15 | T2.2 | e2fcc6d84 | headless: todo en verde (screenshot 04) |
| 2026-12-15 | T3.1 | 5dd3a4759 | flag movido a common/edition.ts; manageUpdates + menú gateados; 84/84 |
| 2026-12-15 | T4.1 | efa4bbc21, 4ca39267c | 4073/4077; 4 TableLength pre-existentes (locale es_CR) |
| 2026-12-15 | T4.2 | (sin cambios) | A/B flag on/off: gating verificado; "No Plugins…" = config plugin system, igual en community |
| 2026-12-15 | T4.3 | (binario local) | AppImage 349M en dist_electron/; smoke ok |
| 2026-12-15 | T5.1 | e9aa0c732 | GIT-WORKSPACES-DESIGN.md |
| 2026-12-15 | T5.2 | e4fb7bca9 | GitWorkspaceService + spec 20/20 |
| 2026-12-15 | T5.3 | 73b07ee14 | handlers IPC + Vuex gitWorkspaces; suite unit 4108/4112 (4 TableLength pre-existentes) |
| 2026-12-15 | T5.4 | 0596488d8 | GitWorkspaceTree + rail git; headless gitTabWorks=true; specs 13/13 |
| 2026-12-15 | T5.5 | d1499f981 | tabs file-backed + save=commit; e2e headless completo verde; suite unit 4121/4126 |
| 2026-12-15 | T5.6 | (este commit) | paths cloud fuera de la UI; gates inertes; código cloud conservado |
| 2026-12-15 | T5.7 | (este commit) | e2e headless completo verde (grupos, anidados, push, delete); suite unit 4121/4126 |
| 2026-12-15 | T5.x | (este commit) | plan completo: todas las tareas de todas las secciones marcadas |
| 2026-12-15 | post-plan | (este commit) | rastros de licencia fuera del GUI: Help "Manage License Keys" y Dev "DEV Switch License State" gateados por UNLOCKED_EDITION; verificación headless de las 11 paid features (scripts/unlocked-edition-check.mjs); specs de menú +2 |
| 2026-12-15 | post-plan | (este commit) | CI @doci: `.github/workflows/doci-release.yml` (push a master con @doci → nsis win + deb/AppImage linux → release doci-<sha> con título/cuerpo del commit); guard doci-* en release-published.yml |
| 2026-12-15 | post-plan | 79aa96363, 5d93d4d17 | fixes para que no falle la creación de binarios: guard doci-* movido a nivel de job y fusionado con los `if:` pre-existentes (el guard workflow-level y las claves `if:` duplicadas hacían que GitHub rechazara el archivo); pierna macos quitada de la matriz push de studio-build-non-production (se cancelaba en cola en el plan del repo). Verificado en vivo: studio-build 4/4 + deb-hardlinks verde, @doci release success |
| 2026-12-15 | T6.5 | 0d60a54e9, e17b9f532 | gate workflow verde en CI tras fix tee/mkdir (run 49660862404); 9/9 verdicts en runner ubuntu-22.04 |
| 2026-12-15 | T6.6 | 6a3438e63 | 4 componentes cloud muertos eliminados; suite unit 4131 passed (4 fallos pre-existentes de locale en TableLength.spec, ajenos al plan); build+AppImage OK; headless 9/9; guards OK |
| 2026-12-15 | post-plan | (este commit) | trigger del pipeline de releases: `@doci` → palabra plana `publicar` en el mensaje del commit (evita mentions/taggeo de usuarios de GitHub). Workflow renombrado doci-release.yml → publicar-release.yml; tags doci-* → publicar-*; guards de release-published.yml actualizados; AGENTS.md actualizado |
| 2026-12-15 | T6.5 | (este commit) | workflow unlocked-edition-gate.yml + exit code por verdicts en el check script; ambas rutas verificadas localmente |
| 2026-12-15 | T6.4 | (este commit) | renameGroup end-to-end: servicio+handler+Vuex+UI (menú contexto, input inline, remapeo de estado); 56/56 specs; e2e git con rename de grupo y push |
| 2026-12-15 | T6.3 | (este commit) | officialDisabled=false; registry oficial habilitado (probe store); plugins bundled verificados en binario empaquetado (AI Shell tab+contenido, ER Diagram tab+UI); tests config+plugins verdes |
| 2026-12-15 | T6.2 | (este commit) | bump 6.3.5 → 6.3.6; frozen-lockfile OK; asset local 6.3.6 |
| 2026-12-15 | T6.1 | (este commit) | `BKS_LINUX_TARGETS` en electron-builder-config + script raíz `bks:build` fija appimage,deb; build local sale 0 y produce AppImage |
| 2026-12-15 | post-plan | (este commit) | Documentación y marca del fork: README.md/README-es.md con sección del fork (edición desbloqueada, git workspaces, pipeline `publicar`, gate CI); CLAUDE.md nota de fork; GUI: línea de versión de la pantalla de conexión → "DarkSite-X (Completa) 6.3.6" y panel About nativo copyright "DarkSite-X (Completa)". Análisis de botón de licencia residual: ninguna superficie alcanzable en el build actual (todos los upsells gateados por isCommunity/isUltimate/isTrial/isCloud = falsos; barrido headless exhaustivo 0 hits) |
| 2026-12-15 | post-plan | 976dbbd3f, a2e3d3d5e | RPM en la generación de binarios: script raíz `bks:build` fija `BKS_LINUX_TARGETS=appimage,deb,rpm` (local verificado: AppImage 349M + deb 267M + rpm 218M, header válido 6.3.6 x86_64); `publicar-release.yml`: step `Install rpm packaging tool` en ubuntu (la imagen del runner no trae rpm, cf. studio-build-non-production.yml), build `--linux appimage deb rpm`, upload de `*.rpm`; docs actualizadas (AGENTS.md, README EN/ES). Fix Windows: el prefijo POSIX de env en el script de raíz rompió el leg windows-2022 (cmd.exe no lo parsea) → `cross-env` como devDependency de raíz (patrón ya usado en los scripts de studio). Pipeline publicar completo verde (run 49674585671); release `publicar-a2e3d3d` con 4 assets: rpm 228M + deb 275M + AppImage 365M + exe 283M |
| 2026-12-16 | T7.1 | 99225110a | Diseño multi-repo: `MULTI-REPO-GIT-WORKSPACES-DESIGN.md` (D1 estado colección+openOrder, D2 selector UI+estado local por repo, D3 identidad pestaña (gitRepoPath, gitPath), D4 persistencia user_setting, D5 backend sin cambios); Sección 7 del plan creada (T7.1–T7.6) |
| 2026-12-16 | T7.2 | 0ca5dca0f | Módulo multi-repo: openOrder/repos/activeRepoPath; acciones con repoPath explícito; setRepoOpened mergea re-opens; GitWorkspaceTree adaptado (getters); specs focal 62/62; lint limpio |
| 2026-12-16 | T7.3 | 0b9c1e8d7 | Identidad de pestaña (gitRepoPath, gitPath): GitTabContext; matches() por par con fallback legacy; TabQueryEditor save/load explícitos; specs 52/52 focal + 31 tabs adyacentes |
| 2026-12-16 | T7.4 | 884633e77 | Selector de repo (basename + ● dirty) + botón añadir repo en heading + estado de árbol por repo (watcher save/restore); specs componente 20/20; e2e dos repos verde (commits aislados, filas aisladas, cierre secuencial); build OK |
| 2026-12-16 | T7.5 | 89c567b65 | Persistencia open/close → user_setting `gitWorkspace.openRepos`; restore al arrancar (App.vue) con poda de paths muertos; specs módulo 26/26; verificación real doble-arranque PERSISTENCE_OK |
| 2026-12-16 | T7.6 | 8d70bbe15 | Verificación final: unit 4150 passed (4 pre-existentes locale TableLength); guards 5/5; lint 0 errores; e2e git verde; unlocked-check 9/9; Sección 7 completa |
| 2026-12-16 | T9.1 | 1655b24e7 | Wiring firma Windows: passthrough WIN_CSC_LINK/WIN_CSC_KEY_PASSWORD en publicar-release.yml y studio-build-non-production.yml; README EN/ES |
| 2026-12-16 | T8.1/T8.2 | 6600fa998 | macOS en CI bloqueado: run 49822593556 demostró runners macOS inexistentes para el plan del repo (cancelled en cola ~16 min; job release skipped → pipeline sin release); pata macos revertida, hallazgo documentado en workflow + READMEs; Sección 8 cerrada como diferida (requiere runner self-hosted). Verificación: run publicar 49827109956 success → release publicar-6600fa9 (4 assets win+linux); build non-production del sha también success |
| 2026-12-16 | T10.1 | 003fdea8d | `ahead`/`behind` invertidos en `GitWorkspaceService.status()` corregidos; spec con remoto divergido (26/26 verdes) |
| 2026-12-16 | T10.2 | 79e474c73 | `GitWorkspaceService.commit()` respeta `user.name`/`user.email` configurados y cae a default solo si faltan (28/28 verdes) |
| 2026-12-16 | T10.3 | 396ec4b2e | `TabQueryEditor.loadGitFile()` valida `gitRepoPath` + `gitFilePath`; `test:unit` fija `LC_ALL=en_US.UTF-8` (`TableLength.spec` 8/8); scripts `typecheck`/`all:typecheck` agregados; `all:lint` 0 errores |
| 2026-12-16 | T10.4 | dbff8c4e1 | Auditoría de getters cloud residuales: sin callers vivos en UI; plumbing intacto |
| 2026-12-16 | T11.1 | ecdc4df88 | `fetch()` y `pull()` (`--ff-only`) en servicio, handlers IPC, módulo Vuex y `GitWorkspaceTree.vue`; 77/77 specs git verdes |
| 2026-12-16 | T11.2 | 1d8370192 | `createGroup()` y `deleteGroup()` en servicio, handlers IPC, Vuex y `GitWorkspaceTree.vue` (botón + menú contexto + poda de subtree); 80/80 specs git verdes |
| 2026-12-16 | T11.3 | 616e5507c | Modal de mensaje de commit opcional en `TabQueryEditor.vue` (`saveGitFile(message?)`) + cierre de tabs vinculadas vía `AppEvent.closeGitRepoTabs` en `CoreTabs.vue`; 41/41 specs verdes |
| 2026-12-16 | T11.4 | 4fe76262c | Auto-refresh de status/árbol con throttle (2s) al enfocar la ventana (`focus`) en `GitWorkspaceTree.vue`; 82/82 specs git verdes |
| 2026-12-16 | post-plan | 82e4c7dbb | Verificación completa Secciones 10–11: `test:unit` 4165+213 (0 fallos), `all:lint` 0 errores, guards 5/5, `pnpm build` OK, `unlocked-edition-check` 9/9, `git-workspaces-e2e` verde; trigger release `publicar` |
| 2026-12-16 | T12.1 | 6a2222f11 | Migración `20261216_add_typography_settings`, helper `src/common/typography.ts` + wiring en `App.vue`; 4/4 specs verdes |
| 2026-12-16 | T12.2 | 15f4736ea | `.primary-sidebar` y `.tabulator` conectados a `--workspace-font-family` y `--workspace-font-size`; `build:vite` verde |
| 2026-12-16 | T12.3 | (este commit) | `TypographyConfig.vue` en `ConfigModal.vue` (2 perfiles independientes, fuentes locales + custom, vista previa, reset); specs `6/6`, `all:lint` 0 errores, `pnpm build` verde |

Convención de push: push a `origin` tras cada commit (barato, sobrevive sesiones perdidas).