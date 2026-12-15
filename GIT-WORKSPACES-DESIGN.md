# Git-backed workspaces — Diseño (T5.1)

Diseño para reemplazar Cloud Workspaces por workspaces respaldados por un repositorio Git. Compañero de `UNLOCKED-EDITION-PLAN.md` (Sección 5). Fecha: 2026-12-15.

## Superficies existentes mapeadas (evidencia)

| Superficie | Qué hace hoy |
|---|---|
| `IWorkspace` (`src/common/interfaces/IWorkspace.ts`) | `{ id, type: 'local'\|'cloud', name, active, level, currentMembership }`; `LocalWorkspace.id = -1` es centinela ("can never exist in a real database") |
| `store/index.ts` getters | `workspace` (resuelve por id desde `credentials/workspaces`), `isCloud` (`workspaceId !== -1`), `cloudClient` (clona client por workspace) |
| `CredentialsModule` | guarda credenciales cloud (`CloudCredential` en appdb) + lista de workspaces vía `client.workspaces.list()` |
| `handlers/workspaceHandlers.ts` | `workspace/setActive` crea el `CloudClient` por sesión (state main); importers query/connection suben directorios al cloud |
| `lib/cloud/CloudClient.ts` + controllers | axios contra `platformInfo.cloudUrl`; controllers: Workspaces, Queries, QueryFolders, Connections, ConnectionFolders, Audits, UsedQueries, Memberships, AccessGrants, Plugins, LicenseKey |
| `store/modules/data/StoreHelpers.ts` | `havingCli` / `safelyDo` envuelven llamadas cloud desde los data modules (queries, tabs) |
| UI | `WorkspaceSidebar.vue` (lista + account button cuando `workspaceId > 0`), `WorkspaceDeleteModal`, `NewWorkspaceButton`, gates `canAccessCloudWorkspaces` en conexión/favoritos |
| appdb | tablas scopeadas por `workspaceId`: pins, saved_connection, tabs, hidden_entities, hidden_schemas, connection_pins, query audits… (default -1 = local) |

## Decisiones de diseño

### 1. Modelo: `IWorkspace.type` gana `'git'`

- Nuevo workspace: `{ id: <hash/negativo propio>, type: 'git', name: <basename del repo>, repoPath }`.
- **No** reutilizamos el id numérico cloud: los ids git viven en su propio espacio (negativos, ej. `-1000 - crc32(repoPath)`) para que `workspaceId !== -1` (isCloud-ish) siga funcionando en código existente sin tocarlo… aunque la meta (T5.6) es que la noción "cloud" desaparezca de la UI.
- `LocalWorkspace` (-1) intacto: el workspace local siempre existe.

### 2. Servicio: `GitWorkspaceService` en main (`src/backend/lib/git/`)

Proceso main tiene Node completo → `child_process` contra el binario `git` del sistema (cero deps nuevas; sin libgit2).

Contrato (IPC `gitWorkspace/*`):

```
gitWorkspace/open        ({ repoPath }) → { workspace: IWorkspace, root: string, branch: string, remote?: string, dirty: string[] }
gitWorkspace/close        () → void
gitWorkspace/listTree     ({ repoPath, relDir? }) → { groups: string[], files: { path, size, mtime }[] }
gitWorkspace/readFile     ({ relPath }) → string (solo texto; binarios → error tipado)
gitWorkspace/writeFile    ({ relPath, content, message? }) → { commit?: string }   // mkdir -p del grupo + git add + commit
gitWorkspace/createFile   ({ relPath, content, message? }) → { commit?: string }   // falla si existe
gitWorkspace/deleteFile   ({ relPath, message? }) → { commit?: string }            // git rm
gitWorkspace/renameFile   ({ from, to, message? }) → { commit?: string }           // git mv
gitWorkspace/status       () → { branch, ahead, behind, dirty: string[] }
gitWorkspace/push         () → { ok, error? }                                      // opcional; credenciales las resuelve el git del sistema
gitWorkspace/initRepo     ({ dir }) → { repoPath }                                   // git init si el dir no es repo
```

- **Serialización**: cola de promises en el servicio (una operación git a la vez por repo) — dos ventanas commiteando no entremezclan índice.
- **Mensajes de commit** por operación con default generado (`Update <path>`, `Add <group>/<name>`, `Delete <path>`, `Rename <from> → <to>`); el renderer puede pasar uno.
- **Push**: solo si el repo tiene remote; delegamos auth al git del sistema (credential helper / ssh-agent). Nunca pedimos credenciales en la app.
- **Grupos = directorios**: `listTree` lista un nivel; los grupos son directorios (anidados permitidos, render colapsable). Archivos = scripts (`.sql` y texto plano); binarios se listan pero no se abren en el editor.

### 3. Renderer: módulo Vuex `gitWorkspaces`

- Estado: `{ status: 'closed'|'opening'|'open', repoPath, branch, remote, dirty, ahead, behind, tree, error }` (implementado: `repoPath` en vez de un `IWorkspace` fabricado; el nombre se deriva por getter).
- Actions: open/initRepo/close/refreshTree/listDir/refreshStatus + ops (write/create/delete/rename/push) que re-frescan el árbol tras cada commit.
- `store/index.ts`: getter `workspace` resuelve también desde `gitWorkspaces` (cuando type==='git'); `isCloud` se queda pero ya no se usa para gating de pago (el gating de cloud workspaces desaparece en T5.6). *(T5.3: el módulo se registra como `gitWorkspaces`; los getters root no se tocan aún — se revisitán en T5.6.)*

### 4. UI (T5.4)

- `WorkspaceSidebar`: entrada "Open Git repository…" (dialog nativo de carpeta vía IPC `shell.openDirectory` o `dialog.showOpenDialog` en main) + las workspaces git abiertas como blobs seleccionables (mismo patrón que hoy).
- Árbol de grupos/scripts con acciones: nuevo archivo (elige grupo), renombrar, eliminar, guardar (Ctrl+S en pestaña file-backed), push (si remote), indicador dirty/ahead-behind.
- `WorkspaceDeleteModal` hoy elimina del cloud → para git: cierra el workspace (no borra el repo) + opción "remove from list".

### 5. Editor (T5.5)

- Abrir script → pestaña nueva file-backed (reutiliza el machinery de query tabs con `filePath`; el save escribe + commit en vez de solo escribir).
- Dirty indicator existente reutilizado; el commit happens on save.

### 6. Retiro de cloud (T5.6)

- Quitar de la UI: account button, new-cloud-workspace button, gates `canAccessCloudWorkspaces` (quedan inertes: con edition unlocked ya son truthy/falsy irrelevantes).
- NO borrar `lib/cloud/*` ni `CloudCredential` (código muerto controlado; migraciones appdb intactas). Menos superficie de rotura.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Dos ventanas commiteando al mismo repo | cola serializada en el servicio (main) |
| Repo grande / muchos archivos | listado lazy por directorio; sin watcher global (refresh tras ops + on-focus) |
| Archivos binarios | `readFile` tipa error; UI los lista pero deshabilita abrir |
| Push sin credenciales configuradas | delegar al git del sistema; mostrar error tal cual lo reporta git |
| Repos con hooks que fallan | el commit falla → el error se surfacea en noty; el archivo queda staged (estado visible en dirty) |
| Convivencia con `workspaceId` en tablas appdb | workspaces git usan ids negativos propios; las tablas ya filtran por workspaceId default -1 |

## Tareas (en UNLOCKED-EDITION-PLAN.md §5)

T5.2 servicio + specs (repos temporales) → T5.3 IPC + módulo Vuex → T5.4 UI sidebar/árbol → T5.5 editor file-backed → T5.6 retiro paths cloud de UI → T5.7 verificación end-to-end.