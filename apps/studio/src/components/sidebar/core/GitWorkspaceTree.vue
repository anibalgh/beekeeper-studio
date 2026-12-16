<template>
  <div class="sidebar-favorites flex-col expand git-workspace-tree">
    <div class="sidebar-list">
      <div class="list-group">
        <div class="list-heading row">
          <div class="sub row flex-middle expand">
            <div class="expand noselect" :title="repoPath || ''">
              {{ headingTitle }}
            </div>
            <div
              class="actions"
              v-if="isOpen"
            >
              <a
                @click.prevent="openExisting"
                title="Open repository…"
              >
                <i class="material-icons">folder_open</i>
              </a>
              <a
                @click.prevent="startNewFile('.')"
                title="New file"
              >
                <i class="material-icons">add</i>
              </a>
              <a
                @click.prevent="startNewGroup('.')"
                title="New group"
              >
                <i class="material-icons">create_new_folder</i>
              </a>
              <a
                @click.prevent="refresh"
                title="Refresh"
              >
                <i class="material-icons">refresh</i>
              </a>
              <a
                v-if="remote"
                @click.prevent="pullRepo"
                title="Pull from origin"
              >
                <i class="material-icons">cloud_download</i>
              </a>
              <a
                v-if="remote"
                @click.prevent="pushRepo"
                title="Push to origin"
              >
                <i class="material-icons">cloud_upload</i>
              </a>
              <a
                @click.prevent="closeRepo"
                title="Close repository"
              >
                <i class="material-icons">link_off</i>
              </a>
            </div>
          </div>
        </div>

        <!-- repo picker: one option per open repository -->
        <div
          class="git-repo-picker"
          v-if="openRepos.length"
        >
          <select
            :value="repoPath"
            @change="onRepoSelect"
          >
            <option
              v-for="repo in openRepos"
              :key="repo.repoPath"
              :value="repo.repoPath"
              :title="repo.repoPath"
            >{{ repoOptionLabel(repo) }}</option>
          </select>
        </div>

        <div
          class="git-status-row"
          v-if="isOpen"
        >
          <span
            class="badge"
            v-if="branch"
            v-tooltip.bottom="'Current branch'"
          >{{ branch }}</span>
          <span
            class="badge"
            v-if="dirtyCount"
            v-tooltip.bottom="'Uncommitted changes in the working tree'"
          >{{ dirtyCount }} changed</span>
          <span
            class="badge"
            v-if="ahead"
            v-tooltip.bottom="'Commits ahead of the upstream branch'"
          >↑ {{ ahead }}</span>
          <span
            class="badge"
            v-if="behind"
            v-tooltip.bottom="'Commits behind the upstream branch'"
          >↓ {{ behind }}</span>
        </div>

        <!-- Closed: no repository open -->
        <div
          class="git-empty-state"
          v-if="!isOpen"
        >
          <p>No Git repository open</p>
          <button
            class="btn btn-flat btn-block"
            type="button"
            @click.prevent="openExisting"
          >
            <i class="material-icons">folder_open</i>
            <span>Open repository…</span>
          </button>
          <button
            class="btn btn-flat btn-block"
            type="button"
            @click.prevent="initNew"
          >
            <i class="material-icons">flag</i>
            <span>Initialize repository…</span>
          </button>
          <error-alert
            v-if="error"
            :error="error"
            title="Git workspace error"
          />
        </div>

        <!-- Open: flat list of groups and files -->
        <nav
          class="list-body"
          v-else
        >
          <template v-for="row in rows">
            <!-- inline name input: new file or rename -->
            <div
              v-if="row.kind === 'input'"
              :key="row.key"
              class="git-input-row"
              :style="{ paddingLeft: `${row.depth * 14 + 8}px` }"
            >
              <input
                ref="nameInput"
                type="text"
                :value="inputValue"
                :placeholder="row.placeholder"
                @input="onInput"
                @keyup.enter="commitInput"
                @keyup.esc="cancelInput"
              >
            </div>

            <!-- group (directory) -->
            <div
              v-else-if="row.kind === 'group'"
              :key="row.key"
              class="git-row selectable"
              :style="{ paddingLeft: `${row.depth * 14 + 8}px` }"
              @click.prevent="toggleGroup(row.relPath)"
              @contextmenu="groupMenu($event, row)"
            >
              <i class="material-icons git-row-icon">{{ row.expanded ? 'expand_more' : 'chevron_right' }}</i>
              <i class="material-icons git-row-icon">folder</i>
              <span class="git-row-name noselect">{{ row.name }}</span>
            </div>

            <!-- file (script) -->
            <div
              v-else
              :key="row.key"
              class="git-row selectable"
              :class="{ selected: selectedFile === row.relPath }"
              :style="{ paddingLeft: `${row.depth * 14 + 8}px` }"
              :title="row.relPath"
              @click.prevent="selectFile(row.relPath)"
              @dblclick="openFile(row)"
              @contextmenu="fileMenu($event, row)"
            >
              <i class="material-icons git-row-icon">description</i>
              <span class="git-row-name noselect">{{ row.name }}</span>
            </div>
          </template>
          <div
            class="git-empty-state"
            v-if="isOpen && !rows.length"
          >
            <p>Repository is empty</p>
          </div>
        </nav>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import Vue from 'vue'
import { AppEvent } from '@/common/AppEvent'
import { GitFileEntry } from '@/backend/lib/git/GitWorkspaceService'
import { GitRepoState } from '@/store/modules/GitWorkspacesModule'
import ErrorAlert from '@/components/common/ErrorAlert.vue'

interface GroupRow {
  key: string
  kind: 'group'
  depth: number
  name: string
  relPath: string
  expanded: boolean
}

interface FileRow {
  key: string
  kind: 'file'
  depth: number
  name: string
  relPath: string
  entry: GitFileEntry
}

interface InputRow {
  key: string
  kind: 'input'
  depth: number
  name?: string
  relPath?: string
  placeholder: string
}

type TreeRow = GroupRow | FileRow | InputRow

export default Vue.extend({
  name: 'GitWorkspaceTree',
  components: { ErrorAlert },
  data() {
    return {
      // relDir -> listing, for expanded groups (lazy loaded)
      dirListings: {} as Record<string, { groups: string[], files: GitFileEntry[] }>,
      expandedDirs: [] as string[],
      selectedFile: null as string | null,
      // inline input state: 'new' creates a file, 'new-group' creates a folder,
      // 'rename' moves a file, 'rename-group' moves a directory (group)
      inputMode: null as 'new' | 'new-group' | 'rename' | 'rename-group' | null,
      inputTarget: null as string | null,
      inputValue: '',
      // per-repository snapshot of the tree state above, saved when the active
      // repo changes so expansion/selection survives switching repos
      localTreeState: {} as Record<string, { expandedDirs: string[], dirListings: Record<string, { groups: string[], files: GitFileEntry[] }>, selectedFile: string | null }>,
      lastFocusRefreshAt: 0,
    }
  },
  mounted() {
    window.addEventListener('focus', this.onWindowFocus)
  },
  beforeDestroy() {
    window.removeEventListener('focus', this.onWindowFocus)
  },
  watch: {
    repoPath(newPath: string | null, oldPath: string | null) {
      if (newPath === oldPath) return
      this.saveLocalTreeState(oldPath)
      this.loadLocalTreeState(newPath)
    },
  },
  computed: {
    /** State of the active repository; null when nothing is open */
    repo(): GitRepoState | null {
      return this.$store.getters['gitWorkspaces/activeRepo']
    },
    isOpen(): boolean {
      return !!this.repo
    },
    repoPath(): string | null {
      return this.repo?.repoPath ?? null
    },
    remote(): string | null {
      return this.repo?.remote ?? null
    },
    branch(): string | null {
      return this.repo?.branch ?? null
    },
    dirty(): string[] {
      return this.repo?.dirty ?? []
    },
    ahead(): number {
      return this.repo?.ahead ?? 0
    },
    behind(): number {
      return this.repo?.behind ?? 0
    },
    error(): string | null {
      return this.$store.state.gitWorkspaces.error
    },
    tree() {
      return this.repo?.tree ?? null
    },
    openRepos(): GitRepoState[] {
      return this.$store.getters['gitWorkspaces/openRepos']
    },
    dirtyCount(): number {
      return this.dirty.length
    },
    headingTitle(): string {
      if (!this.isOpen) return 'Git Scripts'
      return this.$store.getters['gitWorkspaces/workspaceName'] || 'Git Scripts'
    },
    rootFiles(): GitFileEntry[] {
      return this.tree?.files ?? []
    },
    rootGroups(): string[] {
      return this.tree?.groups ?? []
    },
    rootFilesEmptyHint(): boolean {
      return !this.rootGroups.length && !this.rootFiles.length
    },
    rows(): TreeRow[] {
      const out: TreeRow[] = []
      if (!this.isOpen || !this.repoPath) return out
      this.flatten('.', 0, out)
      return out
    },
  },
  methods: {
    // ---- repo lifecycle -------------------------------------------------

    pickDirectory(): string | null {
      // Test seam: e2e scripts set `window.__bksTestOpenDirectory` (only under
      // TEST_MODE) to drive the picker headlessly; unset in normal use.
      const testPath = (window as any).__bksTestOpenDirectory
      if (typeof testPath === 'string' && testPath) return testPath
      const result = this.$native.dialog.showOpenDialogSync({
        properties: ['openDirectory'],
      })
      if (Array.isArray(result)) return result[0] ?? null
      return null
    },

    async openExisting() {
      const dir = this.pickDirectory()
      if (!dir) return
      try {
        // the repoPath watcher swaps the per-repo tree state on switch
        await this.$store.dispatch('gitWorkspaces/open', { repoPath: dir })
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    async initNew() {
      const dir = this.pickDirectory()
      if (!dir) return
      try {
        await this.$store.dispatch('gitWorkspaces/initRepo', { dir })
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    async closeRepo() {
      if (!this.repoPath) return
      const closing = this.repoPath
      await this.$store.dispatch('gitWorkspaces/close', { repoPath: closing })
      this.$root.$emit(AppEvent.closeGitRepoTabs, closing)
    },

    async refresh() {
      if (!this.repoPath) return
      try {
        await this.$store.dispatch('gitWorkspaces/refreshTree', { repoPath: this.repoPath })
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    async onWindowFocus() {
      if (!this.repoPath) return
      const now = Date.now()
      if (now - this.lastFocusRefreshAt < 2000) return
      this.lastFocusRefreshAt = now
      try {
        await this.$store.dispatch('gitWorkspaces/refreshTree', { repoPath: this.repoPath })
        await this.refreshExpandedListings()
      } catch {
        // background focus refresh fails silently; explicit Refresh surfaces errors
      }
    },

    async pushRepo() {
      if (!this.repoPath) return
      try {
        const result = await this.$store.dispatch('gitWorkspaces/push', { repoPath: this.repoPath })
        if (!result.ok) {
          this.$noty.error(result.error ?? 'Push failed')
        }
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    async pullRepo() {
      if (!this.repoPath) return
      try {
        const result = await this.$store.dispatch('gitWorkspaces/pull', { repoPath: this.repoPath })
        if (!result.ok) {
          this.$noty.error(result.error ?? 'Pull failed')
          return
        }
        await this.refreshExpandedListings()
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    resetLocalState() {
      this.dirListings = {}
      this.expandedDirs = []
      this.selectedFile = null
      this.cancelInput()
    },

    // ---- repo picker -----------------------------------------------------

    async onRepoSelect(event: Event) {
      const value = (event.target as HTMLSelectElement).value
      if (!value || value === this.repoPath) return
      try {
        await this.$store.dispatch('gitWorkspaces/setActive', { repoPath: value })
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    repoOptionLabel(repo: GitRepoState): string {
      const parts = repo.repoPath.replace(/[/\\]+$/, '').split(/[/\\]/)
      const name = parts[parts.length - 1] || repo.repoPath
      return repo.dirty.length ? `${name} ●` : name
    },

    saveLocalTreeState(repoPath: string | null) {
      if (!repoPath) return
      this.$set(this.localTreeState, repoPath, {
        expandedDirs: [...this.expandedDirs],
        dirListings: { ...this.dirListings },
        selectedFile: this.selectedFile,
      })
    },

    loadLocalTreeState(repoPath: string | null) {
      const saved = repoPath ? this.localTreeState[repoPath] : undefined
      if (saved) {
        this.expandedDirs = [...saved.expandedDirs]
        this.dirListings = { ...saved.dirListings }
        this.selectedFile = saved.selectedFile
      } else {
        this.resetLocalState()
      }
      this.cancelInput()
    },

    // ---- tree -----------------------------------------------------------

    async toggleGroup(relPath: string) {
      if (!this.repoPath) return
      const idx = this.expandedDirs.indexOf(relPath)
      if (idx >= 0) {
        this.expandedDirs.splice(idx, 1)
        return
      }
      this.expandedDirs.push(relPath)
      try {
        const listing = await this.$store.dispatch('gitWorkspaces/listDir', { repoPath: this.repoPath, relDir: relPath })
        this.$set(this.dirListings, relPath, listing)
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
        const i = this.expandedDirs.indexOf(relPath)
        if (i >= 0) this.expandedDirs.splice(i, 1)
      }
    },

    flatten(relDir: string, depth: number, out: TreeRow[]) {
      const listing = relDir === '.' ? this.tree : this.dirListings[relDir]
      if (!listing) return
      for (const group of listing.groups) {
        const childRel = relDir === '.' ? group : `${relDir}/${group}`
        const expanded = this.expandedDirs.includes(childRel)
        out.push({
          key: `group:${childRel}`,
          kind: 'group',
          depth,
          name: group,
          relPath: childRel,
          expanded,
        })
        if (expanded) this.flatten(childRel, depth + 1, out)
        if ((this.inputMode === 'new' || this.inputMode === 'new-group') && this.inputTarget === childRel) {
          out.push(this.inputRow(childRel, depth + 1, this.inputMode === 'new-group' ? 'Group name' : 'File name'))
        }
        if (this.inputMode === 'rename-group' && this.inputTarget === childRel) {
          out.push(this.inputRow(childRel, depth, 'New path'))
        }
      }
      for (const file of listing.files) {
        out.push({
          key: `file:${file.path}`,
          kind: 'file',
          depth,
          name: file.path.split('/').pop(),
          relPath: file.path,
          entry: file,
        })
        if (this.inputMode === 'rename' && this.inputTarget === file.path) {
          out.push(this.inputRow(file.path, depth, 'New path'))
        }
      }
      if (relDir === '.' && (this.inputMode === 'new' || this.inputMode === 'new-group') && this.inputTarget === '.') {
        // top-level new-file / new-group input renders above the groups
        out.unshift(this.inputRow('.', 0, this.inputMode === 'new-group' ? 'Group name' : 'File name'))
      }
    },

    inputRow(target: string, depth: number, placeholder: string): InputRow {
      return {
        key: 'input-row',
        kind: 'input',
        depth,
        placeholder,
      }
    },

    selectFile(relPath: string) {
      this.selectedFile = relPath
    },

    openFile(row: FileRow) {
      this.$root.$emit(AppEvent.openGitFile, { repoPath: this.repoPath, relPath: row.relPath })
    },

    // ---- file operations -------------------------------------------------

    groupMenu(event: MouseEvent, row: GroupRow) {
      this.$bks.openMenu({
        event,
        item: row,
        options: [
          {
            name: 'New file…',
            handler: () => this.startNewFile(row.relPath),
          },
          {
            name: 'New group…',
            handler: () => this.startNewGroup(row.relPath),
          },
          {
            name: 'Rename…',
            handler: () => this.startRenameGroup(row.relPath),
          },
          {
            name: 'Delete group',
            handler: () => this.deleteGroup(row.relPath),
          },
        ],
      })
    },

    fileMenu(event: MouseEvent, row: FileRow) {
      this.$bks.openMenu({
        event,
        item: row,
        options: [
          {
            name: 'Open in editor',
            handler: () => this.openFile(row),
          },
          {
            name: 'Rename…',
            handler: () => this.startRename(row.relPath),
          },
          {
            name: 'Delete',
            handler: () => this.deleteFile(row.relPath),
          },
        ],
      })
    },

    startNewFile(relDir: string) {
      this.inputMode = 'new'
      this.inputTarget = relDir
      this.inputValue = ''
      this.$nextTick(() => this.focusInput())
    },

    startNewGroup(relDir: string) {
      this.inputMode = 'new-group'
      this.inputTarget = relDir
      this.inputValue = ''
      this.$nextTick(() => this.focusInput())
    },

    startRename(relPath: string) {
      this.inputMode = 'rename'
      this.inputTarget = relPath
      this.inputValue = relPath
      this.$nextTick(() => this.focusInput())
    },

    startRenameGroup(relPath: string) {
      this.inputMode = 'rename-group'
      this.inputTarget = relPath
      this.inputValue = relPath
      this.$nextTick(() => this.focusInput())
    },

    focusInput() {
      const inputs = this.$refs.nameInput as HTMLInputElement[] | HTMLInputElement
      const input = Array.isArray(inputs) ? inputs[0] : inputs
      input?.focus()
    },

    onInput(event: Event) {
      this.inputValue = (event.target as HTMLInputElement).value
    },

    cancelInput() {
      this.inputMode = null
      this.inputTarget = null
      this.inputValue = ''
    },

    async commitInput() {
      if (!this.inputMode || !this.inputTarget) return
      const value = this.inputValue.trim().replace(/^[/\\]+/, '')
      if (!value) {
        this.cancelInput()
        return
      }
      const mode = this.inputMode
      const from = this.inputTarget
      try {
        if (mode === 'new') {
          const relPath = from === '.' ? value : `${from}/${value}`
          await this.$store.dispatch('gitWorkspaces/createFile', { repoPath: this.repoPath, relPath, content: '' })
        } else if (mode === 'new-group') {
          const relDir = from === '.' ? value : `${from}/${value}`
          await this.$store.dispatch('gitWorkspaces/createGroup', { repoPath: this.repoPath, relDir })
        } else if (mode === 'rename-group') {
          await this.$store.dispatch('gitWorkspaces/renameGroup', { repoPath: this.repoPath, from, to: value })
          this.relocateSubtreeState(from, value)
        } else {
          await this.$store.dispatch('gitWorkspaces/renameFile', {
            repoPath: this.repoPath,
            from,
            to: value,
          })
        }
        this.cancelInput()
        await this.refreshExpandedListings()
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    /** Remap local tree state after a group moved from `from` to `to`. */
    relocateSubtreeState(from: string, to: string) {
      const remap = (rel: string): string =>
        rel === from ? to : rel.startsWith(`${from}/`) ? `${to}${rel.slice(from.length)}` : rel
      this.expandedDirs = this.expandedDirs.map(remap)
      const listings: Record<string, { groups: string[], files: GitFileEntry[] }> = {}
      for (const [key, listing] of Object.entries(this.dirListings)) {
        listings[remap(key)] = listing
      }
      this.dirListings = listings
      if (this.selectedFile) this.selectedFile = remap(this.selectedFile)
    },

    async deleteFile(relPath: string) {
      if (!this.repoPath) return
      try {
        await this.$store.dispatch('gitWorkspaces/deleteFile', { repoPath: this.repoPath, relPath })
        if (this.selectedFile === relPath) this.selectedFile = null
        await this.refreshExpandedListings()
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    async deleteGroup(relPath: string) {
      if (!this.repoPath) return
      try {
        await this.$store.dispatch('gitWorkspaces/deleteGroup', { repoPath: this.repoPath, relDir: relPath })
        this.pruneSubtreeState(relPath)
        await this.refreshExpandedListings()
      } catch (ex: any) {
        this.$noty.error(ex?.message ?? String(ex))
      }
    },

    pruneSubtreeState(relPath: string) {
      const isWithin = (p: string) => p === relPath || p.startsWith(`${relPath}/`)
      this.expandedDirs = this.expandedDirs.filter((d) => !isWithin(d))
      const listings: Record<string, { groups: string[], files: GitFileEntry[] }> = {}
      for (const [key, listing] of Object.entries(this.dirListings)) {
        if (!isWithin(key)) listings[key] = listing
      }
      this.dirListings = listings
      if (this.selectedFile && isWithin(this.selectedFile)) this.selectedFile = null
    },

    /** Re-read every expanded group after a mutation (the module refreshes the root only). */
    async refreshExpandedListings() {
      if (!this.repoPath) return
      for (const relDir of [...this.expandedDirs]) {
        try {
          const listing = await this.$store.dispatch('gitWorkspaces/listDir', { repoPath: this.repoPath, relDir })
          this.$set(this.dirListings, relDir, listing)
        } catch {
          // listing failures surface on the next explicit refresh
        }
      }
    },
  },
})
</script>

<style lang="scss" scoped>
.git-repo-picker {
  padding: 0 0.5rem 0.5rem;

  select {
    width: 100%;
  }
}

.git-status-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  padding: 0 0.5rem 0.25rem;
}

.git-empty-state {
  padding: 0.75rem;

  p {
    margin: 0 0 0.5rem;
    color: var(--text-muted);
  }

  .btn {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    margin-bottom: 0.25rem;
    text-align: left;
  }
}

.git-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  cursor: pointer;

  &:hover {
    background: var(--gray-a2);
  }

  &.selected {
    background: var(--gray-a4);
  }
}

.git-row-icon {
  flex-shrink: 0;
  color: var(--text-muted);
}

.git-row-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.git-input-row {
  padding-right: 0.5rem;

  input {
    width: 100%;
  }
}
</style>