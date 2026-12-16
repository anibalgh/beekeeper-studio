# Multi-repo git workspaces — Diseño fino (T7.1)

Compañero de `GIT-WORKSPACES-DESIGN.md` (Sección 5) y `UNLOCKED-EDITION-PLAN.md` (Sección 7). Fecha: 2026-12-16.

Objetivo: varios repositorios git abiertos a la vez en una ventana, con árbol, estado y commits correctos por repo, y la lista de repos abiertos persistida entre sesiones.

## Estado actual (evidencia)

| Capa | Qué hay hoy | Implicación para multi-repo |
|---|---|---|
| Backend `gitWorkspaceHandlers.ts` | Registry `Map<resolvedPath, GitWorkspaceService>` en el utility process; **todo IPC lleva `repoPath` explícito**; `serviceFor()` crea el servicio lazy | **Cero cambios de backend**: ya soporta N repos por proceso; dos ventanas con el mismo repo comparten la cola serializada |
| `GitWorkspaceService.ts` | Una instancia por repo, cola de promises por instancia | Sin cambios |
| Módulo Vuex `GitWorkspacesModule.ts` | Estado plano de **un solo repo** (`repoPath`, `branch`, `dirty`, `tree`…); acciones resuelven el repo desde `state` implícitamente | Reescribir estado a colección + acciones con `repoPath` explícito |
| `GitWorkspaceTree.vue` | `mapState` de las claves planas; estado local de árbol (`expandedDirs`, `dirListings`, `selectedFile`, input inline) de una instancia | Selector de repo + estado local claveado por repo |
| Pestañas | `CoreTabs.openGitFile(relPath)` → `tab.context = { gitPath }`; dedupe en `TransportOpenTab.matches()` solo por `gitPath`; `TabQueryEditor` lee/escribe vía acciones del módulo sin repoPath | Identidad de pestaña compuesta `(repoPath, relPath)` |
| Persistencia | Ninguna: el estado arranca `closed` en cada arranque | Clave `user_setting` + restore al arrancar |
| IPC settings | `appdb/setting/set` / `appdb/setting/get` ya existen (`appDbHandlers.ts`) | Reutilizar para persistir la lista de repos |

## Decisiones

### D1. Estado del módulo: colección claveada por repoPath

```ts
export interface GitRepoState {
  repoPath: string
  branch: string | null
  remote: string | null
  dirty: string[]
  ahead: number
  behind: number
  tree: GitTreeListing | null
  error: string | null
}

export interface GitWorkspacesState {
  /** Orden de apertura explícito (los repos son strings no numéricos, pero el orden vive aquí) */
  openOrder: string[]
  repos: Record<string, GitRepoState>
  activeRepoPath: string | null
}
```

- Mutations nuevas: `setRepoOpened({ repoPath, branch, remote, dirty })`, `setRepoClosed(repoPath)`, `setRepoError({ repoPath, error })`, `setRepoTree({ repoPath, tree })`, `setRepoStatus({ repoPath, status })`, `setActiveRepo(repoPath)`.
- **Todas las acciones que tocan un repo llevan `repoPath` explícito** en el payload (`open`, `close`, `refreshTree`, `refreshStatus`, `listDir`, `readFile`, `commitOp` y sus wrappers `createFile`/`writeFile`/`deleteFile`/`renameFile`/`renameGroup`, `push`). Si el repo no está en `repos`, la acción lanza `Git workspace is not open: <path>` (mismo camino de error que hoy, mensaje más específico).
- `open({repoPath})` es **idempotente**: si ya está abierto, solo `setActiveRepo` (sin round-trip IPC).
- `close({repoPath})`: elimina la entrada; si era la activa, activa la siguiente en `openOrder` (o queda `null`).
- Getters: `activeRepo` (GitRepoState | null), `openRepos` (array ordenado), `isOpen` (`activeRepo != null`), `workspaceName` y `isDirty` sobre la activa (compatibilidad).

### D2. UI: selector de repo en GitWorkspaceTree

- Fila superior con `<select>` ligado a `activeRepoPath`; una opción por repo abierto, label = basename + marcador `●` si dirty. Con 0 repos: empty state actual (Open / Initialize). Con ≥1: el selector reemplaza el heading estático; los botones de acción (new file, refresh, push, close) siguen operando sobre el repo activo.
- **Estado local de árbol claveado por repo**: `treeState: Record<repoPath, { expandedDirs, dirListings, selectedFile }>` para que expandir/colapsar sobreviva al cambio de selector. El estado del input inline se resetea al cambiar de repo (evita commitear en el repo equivocado).
- El evento `AppEvent.openGitFile` pasa a payload `{ repoPath, relPath }` (un emisor, un listener: sin compatibilidad retro necesaria).

### D3. Pestañas: identidad compuesta (repoPath, relPath)

- `CoreTabs.openGitFile({ repoPath, relPath })`: `tab.context = { gitRepoPath: repoPath, gitPath: relPath }`.
- `TransportOpenTab.matches()` caso `'query'`: cuando `context.gitPath != null`, identidad = `gitRepoPath` + `gitPath` (dos repos con el mismo relPath son pestañas distintas).
- `TabQueryEditor`: getter `gitRepoPath` nuevo; `saveGitFile()` y `loadGitFile()` pasan `repoPath` a las acciones del módulo. Si el repo se cierra desde el sidebar mientras hay una pestaña abierta, el save/loading lanza el error del módulo → noty de error (falla explícita, aceptada).

### D4. Persistencia entre sesiones

- Clave `user_setting` = `gitWorkspace.openRepos`, valor = JSON array de repoPaths en orden de apertura (escrito vía `appdb/setting/set` tras open/close exitosos).
- Restore: acción `gitWorkspaces/restore` que lee `appdb/setting/get`, despacha `open` por cada path tolerando fallos individuales (repo borrado/movido → se omite y se poda de la lista persistida en el próximo write). Se dispara al montar el root (App.vue) — mismo patrón que otros restores de arranque.
- Dos ventanas comparten la clave (last-writer-wins). Aceptable para v1; cada ventana mantiene su propio estado en memoria.

### D5. Lo que NO cambia

- Backend/servicio/IPC: intactos (el registry ya es multi-repo).
- Mensajes de commit default, cola serializada, push vía git del sistema: intactos.
- `matches()` de otros tabTypes: intacto.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Orden de `Record` con claves tipo entero | `openOrder` explícito como fuente de orden |
| Pestaña abierta de un repo cerrado | La acción del módulo lanza error → noty; el servicio lazy del backend aún escribiría en disco si se llamara sin estado, pero el renderer ya no lo hace |
| Dos ventanas persistiendo la lista | Last-writer-wins en v1; estado en memoria es por ventana |
| Churn de specs del módulo/componente | Los specs existentes se actualizan al nuevo shape de state; los de handler/servicio no tocan |

## Tareas (Sección 7 de UNLOCKED-EDITION-PLAN.md)

T7.1 este documento → T7.2 módulo multi-repo + specs → T7.3 identidad de pestañas (CoreTabs/TransportOpenTab/TabQueryEditor) + specs → T7.4 UI selector + estado local por repo + specs de componente + extensión del e2e (dos repos) → T7.5 persistencia `user_setting` + restore + specs → T7.6 verificación final (suite unit completa, e2e git, headless unlocked check).