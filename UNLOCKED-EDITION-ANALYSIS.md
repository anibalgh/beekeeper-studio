# Unlocked Edition — Analysis (reference)

Análisis de referencia: cómo funciona el sistema de licenciamiento/trial de Beekeeper Studio y qué hace falta modificar para que un build propio funcione al 100% con las características de la versión de pago, sin licencia y sin pedir compra/registro.

Compañero de `UNLOCKED-EDITION-PLAN.md` (el plan operativo tarea por tarea). Fecha del análisis: 2026-12-14, sobre el commit `2a205d248`.

## 1. Arquitectura del sistema de licencias

```
┌─ FUENTE DE VERDAD (proceso main) ────────────────────────────────┐
│ appdb SQLite: tabla license_keys (LicenseKey entity)             │
│   src/common/appdb/models/LicenseKey.ts                          │
│   └─ keysToStatus(licenses) → LicenseStatus {edition, condition} │
│      · 0 rows → community "No license found"                     │
│      · vencida → community "Expired valid date"                  │
│      · vigente + versión OK (o maxAllowedAppRelease null)        │
│        → ultimate                                                │
│                                                                    │
│ license.json / license-dev.json + production_pub.pem              │
│   src/backend/lib/OfflineLicense.ts                               │
│   └─ firma RSA/SHA256 verificada contra la public key empaquetada │
│      → toLicenseStatus() → keysToStatus()                         │
│      (tiene prioridad sobre TODO si la firma verifica)            │
└──────────────┬─────────────────────────────────────────────────────┘
       IPC "license/getStatus"  ← src/handlers/licenseHandlers.ts
                │  serializa los getters a valores planos
┌──────────────▼─ RENDERER ─────────────────────────────────────────┐
│ Vuex module `licenses` (src/store/modules/LicenseModule.ts)       │
│   · sync() al init; updateAll() en intervalo → CloudClient        │
│     valida keys reales contra el servidor de licencias            │
│   · Trial: startTrialIfNeverStarted() crea una TrialLicense de    │
│     14 días localmente en CADA arranque (sin red)                 │
└──────────────┬─────────────────────────────────────────────────────┘
   rootGetters: isUltimate / isCommunity / isTrial / isLifetime /
                canAccessCloudWorkspaces / licenseDaysLeft
       ├─ ~30 componentes con gates v-if/v-show (76 referencias)
       ├─ UI de upsell: UpgradePanel embebido en pestañas, cards, modales
       ├─ Modales/toasts: trial-ended, expiración, noty "expires in X"
       └─ Plugin service: RegistryModule + gating bks-ai-shell / er-diagram
```

### Hallazgo clave de build

`electron-builder-config.js` y `esbuild.mjs` **no tienen flag de edición**: un solo binario contiene todo el código (community + ultimate) y la edición se decide **100% en runtime** por `keysToStatus()`. No hay que tocar empaquetado. (Los 4 entrypoints viven en `src-commercial/entrypoints/` incluso en builds community.)

### ficheros clave

| Archivo | Rol |
|---|---|
| `src/lib/license.ts` | Clase `LicenseStatus` (getters isUltimate/isCommunity/isTrial/isLifetime/canAccessCloudWorkspaces) + enum DevLicenseState |
| `src/common/appdb/models/LicenseKey.ts` | Entity TypeORM + **`keysToStatus()`** (donde nace la edición) + trial creation |
| `src/handlers/licenseHandlers.ts` | IPC: getStatus / get / remove / wipe / createTrialLicense / startTrialIfNeverStarted / getInstallationId |
| `src/backend/lib/OfflineLicense.ts` | Licencia por archivo con firma RSA (`production_pub.pem`) |
| `src/store/modules/LicenseModule.ts` | Estado Vuex + sync/updateAll + orquestación de trial |
| `src/lib/trial.ts` | Estado local del diálogo trial-ended (localStorage) |
| `src/lib/paidFeatures.ts` | Catálogo canónico de las 12 features + bookkeeping de uso local |
| `src/App.vue` | validateLicenseExpiry, notifyFreeTrial (noty), updateWindowTitle |

## 2. Las 12 features pagadas y su dependencia

Catálogo en `src/lib/paidFeatures.ts`:

| Feature | ¿Se desbloquea con el flag de edición? |
|---|---|
| Premium databases (Oracle, MongoDB, DuckDB, ClickHouse, Cassandra, Snowflake, DynamoDB…) | ✅ gates `isUltimateType` + getters en ConnectionInterface / TypePicker / QuickSearch / ConnectionListItem |
| AI shell (`bks-ai-shell`) | ✅ plugin propio; **trae tu propia key de modelo** (todo client-side) |
| ER diagram (`bks-er-diagram`) | ✅ plugin propio, client-side |
| JSON sidebar / Import from file / Multi-table export / Backup & restore / Editable results / Query to file | ✅ gates `isCommunity`/`isUltimate` en componentes |
| Enterprise auth (AWS IAM / Azure AD / Kerberos) | ✅ librerías ya empaquetadas (`@azure/msal-node`, etc.) |
| **Cloud workspaces** | ⚠️ **Parcial** — el gate `canAccessCloudWorkspaces` es client-side, pero la sincronización es un servicio hosted (CloudClient → cloudUrl) que requiere cuenta. Ver §5 del plan para el reemplazo por Git |

→ 11 de 12 son puramente client-side; Cloud workspaces degrada a workspace local.

## 3. Puntos de corte (chokepoints) candidatos

### Opción A — `keysToStatus()` ⭐ (elegida)

Único punto por donde pasan las tres rutas (DB, archivo offline, llamada directa del plugin `RegistryModule`). Forzar `edition = "ultimate"` + sintetizar una license key in-memory cuando no hay rows:

- Todo lo aguas abajo se invierte consistente: getters, modales, upsells, plugin registry, título
- La key sintetizada evita el NPE de `licenseDaysLeft` (`status.license.validUntil.getTime()` sin guard)
- `isTrial` → false (key PersonalLicense) → desaparecen noty de trial, trial card y "- Free Trial" del título
- Sin rows en DB → `updateAll()` no itera keys reales → cero llamadas al servidor de licencias

Regla de forcing decidida en el plan: si el status computado ya es `ultimate && !isTrial` (licencia pagada/offline real) se conserva tal cual; en cualquier otro caso (0 rows, trial vigente o vencido, expirada) se fuerza ultimate con key sintetizada. El `!isTrial` importa: una TrialLicense vigente computa como ultimate y dejaría filtrar la UX de trial.

### Opción B — handler `license/getStatus`

Cubre el renderer pero no la llamada directa de `RegistryModule.ts` → 2 parches, riesgo de divergencia.

### Opción C — getters en `src/lib/license.ts`

Cubre todo pero deja el estado internamente inconsistente (`condition`, `license` undefined) → caza-inflamillas. Respaldo si A falla.

## 4. Qué se apaga solo vs limpieza manual

**Se apaga automáticamente** (verificado en código):

- ~30 gates de componentes (`v-if="isUltimate"`, `lockedByLicense`, forms premium en ConnectionInterface)
- `ConnectionUpsellCard` — montado con `v-if="!isUltimate || isTrial"` → falso/falso
- `UpgradePanel` embebido en TabImportTable / TabDatabaseBackup / TabPluginShell (rama `isCommunity`)
- `UpgradeRequiredModal` — solo se abre al clickar una feature gateada; gates abiertos → nunca dispara
- Modales TrialEnded / LicenseExpired / LifetimeLicenseExpired (`validateLicenseExpiry` en App.vue)
- Noty `notifyFreeTrial` (guard `isTrial && isUltimate`) y sufijos del título ("- Free Version" / "- Free Trial")
- Registros de plugins adicionales (`RegistryModule`, gated por `license.isUltimate`)

**Limpieza opcional**: deshabilitar `startTrialIfNeverStarted`; pestaña License en settings / EnterLicenseModal; llamadas `recordPaidFeatureUse()` (inofensivas, quedan locales).

## 5. El binario y trampas operativas

- **Build**: sin cambios — `pnpm bks:build && pnpm electron:build --linux AppImage`; gating runtime
- ⚠️ **Auto-update**: `electron-updater` apunta a releases de upstream → un build modificado sería sobrescrito por la release oficial al actualizarse. Deshabilitar o repuntar (ver plan, T3.1)
- ⚠️ **Legal**: el código es público (`src-commercial/` en el mismo repo bajo EULA comercial; community GPLv3). *Compilar y usar* tu build es tuyo con el fuente completo — **redistribuir** el binario desbloqueado a terceros cruza la línea de la licencia. Definir alcance: personal/interno vs distribución

## 6. Assets de verificación existentes

- 9 specs: `tests/vitest/unit/common/appdb/models/license.spec.ts`, `handlers/licenseHandlers.spec.ts`, `backend/lib/OfflineLicense.spec.js`, `store/LicenseModule.spec.ts`, `store/LicenseModuleTrialEnd.spec.ts`, `components/license/TrialEndedModal.spec.ts`, `components/AppLicenseExpiry.spec.ts`, `lib/paidFeatures.spec.ts`, `lib/trial.spec.ts`
- Menú dev "switch license state" (estados de trial simulados, solo builds dev)
- Recipe headless en AGENTS.md (Playwright `_electron` + TEST_MODE=1 + test ids) y skill `release-qa` para AppImages