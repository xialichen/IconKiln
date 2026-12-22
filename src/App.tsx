import { useEffect, useRef, useState } from 'react'
import { HardDrive } from 'lucide-react'
import { Workbench, WorkbenchHeader, type SaveState } from './Workbench'
import { ModelSession, ModelSettings } from './model/ModelSettings'
import type { SourceOutcome } from './library/SourceEditor'
import { ProjectList } from './projects/ProjectList'
import { BackupButton } from './projects/BackupButton'
import { recordEdit, restoreGraphicVersions } from './projects/history'
import { createProject, projectUrl, type Project } from './projects/project'
import { changeProject, checkRevision, latestProject, ProjectConflict, saveProject } from './projects/save'
import { addProject, DatabaseUpgrade, enter, type Destination } from './projects/storage'

const warning = {
  temporary: '临时模式下，刷新或离开此页会丢失改动。请下载项目备份，存储恢复后从项目列表恢复为独立项目。',
  failed: '本页仍保留改动，强制关闭可能丢失未保存的内容。请检查存储空间和权限后重试，或先下载备份。',
  conflict: '版本冲突，另一个标签页已修改此项目。加载最新版会丢弃本页未保存的项目改动，保留源码草稿和未入库候选。建议先下载备份。',
  deleted: '另一个标签页已删除此项目。请先下载备份，再从项目列表恢复为独立项目。',
}

export function App() {
  const [view, setView] = useState<Destination | null>(null)
  const [save, setSave] = useState<SaveState>('pending')
  const [upgrade, setUpgrade] = useState<string>()
  const [reload, setReload] = useState<'idle' | 'loading' | 'failed'>('idle')
  const queue = useRef<Promise<Project> | null>(null)
  const draft = useRef<Project | null>(null)
  const lastSaved = useRef<Project | null>(null)
  useEffect(() => {
    const id = new URLSearchParams(location.hash.slice(1)).get('project')
      ?? new URLSearchParams(location.search).get('project')
    enter(id, project => setView({ page: 'workbench', project })).then(destination => {
      if (destination.page === 'workbench') {
        lastSaved.current = destination.project
        queue.current = Promise.resolve(destination.project)
        history.replaceState(null, '', projectUrl(destination.project))
      }
      setView(destination)
      setSave('saved')
    }).catch(failed)
  }, [])

  function failed(error: unknown) {
    if (error instanceof ProjectConflict || error instanceof DatabaseUpgrade) {
      queue.current = null
      if (error instanceof DatabaseUpgrade) setUpgrade(error.message)
      setSave(error instanceof ProjectConflict ? error.reason : 'outdated')
    } else setSave('failed')
  }

  useEffect(() => {
    function resume(event: PageTransitionEvent) {
      const pending = queue.current
      if (!event.persisted || !pending) return
      pending.then(current => checkRevision(current)).catch(error => {
        if (pending === queue.current) failed(error)
      })
    }
    window.addEventListener('pageshow', resume)
    return () => window.removeEventListener('pageshow', resume)
  }, [])

  useEffect(() => {
    if (view?.page !== 'workbench' || save === 'saved') return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [view?.page, save])

  function showLatest(project: Project) {
    draft.current = null
    lastSaved.current = restoreGraphicVersions(project)
    queue.current = Promise.resolve(project)
    setView({ page: 'workbench', project })
    setSave('saved')
  }

  async function loadLatest() {
    if (view?.page !== 'workbench' || reload === 'loading') return
    setReload('loading')
    try {
      // 同一项目内加载最新版，不刷新页面或清空用户还未采用的候选。
      showLatest(await latestProject(view.project.id))
      setReload('idle')
    } catch (error) {
      if (error instanceof DatabaseUpgrade || error instanceof ProjectConflict) failed(error)
      setReload('failed')
    }
  }

  async function refreshProject(sourceEditor = false) {
    const pending = queue.current
    if (view?.page !== 'workbench') return
    if (!pending) return save === 'temporary' || save === 'failed' ? view.project : undefined
    try {
      const current = await pending
      const latest = await latestProject(current.id)
      if (pending !== queue.current) return
      if (latest.revision === current.revision) return draft.current ?? current
      // 只同步没有本页改动的项目，不在用户确认其他操作时切走底稿。
      const editing = document.querySelector('dialog[open]') || document.activeElement instanceof HTMLInputElement
      if (draft.current || (!sourceEditor && editing)) {
        throw new ProjectConflict()
      }
      showLatest(latest)
      return latest
    } catch (error) {
      if (pending === queue.current) failed(error)
    }
  }

  const canEdit = save === 'temporary' || save === 'failed' || queue.current !== null
  function edit(next: Project, previous?: Project) {
    if (!canEdit || view?.page !== 'workbench') return
    const project = recordEdit(previous ?? view.project, next)
    draft.current = project
    setView({ page: 'workbench', project })
    if (save !== 'failed' && save !== 'temporary') persist(project)
  }

  async function commitSource(change: (current: Project) => Project | undefined): Promise<SourceOutcome> {
    const previous = queue.current
    if (view?.page !== 'workbench' || !canEdit) return 'blocked'
    if (save === 'temporary' || save === 'failed') {
      const current = await refreshProject(true)
      if (!current) return 'blocked'
      const next = change(current)
      if (!next) return 'blocked'
      edit(next, current)
      return 'applied'
    }
    if (!previous) return 'blocked'
    // 编辑器保留原始输入，直到写入事务确认。版本不符时只接收新版，不记录草稿。
    const result = previous.then(async current => {
      try {
        return await changeProject(current.id, latest => {
          const next = change(restoreGraphicVersions(latest))
          return next && recordEdit(latest, next)
        })
      } catch (error) {
        if (error instanceof ProjectConflict || error instanceof DatabaseUpgrade) throw error
        // 仅本次源码写入回滚，项目仍在上次保存的位置。由编辑器重试刚才的操作。
        return { project: current, interrupted: true }
      }
    })
    trackSave(result.then(({ project }) => project))
    return result.then(outcome => 'interrupted' in outcome ? 'failed'
      : outcome.changed ? 'applied' : 'blocked', () => 'blocked')
  }

  function persist(project: Project) {
    if (!queue.current && (lastSaved.current || save !== 'failed')) return
    // 只有首次建库回滚时重试新增。已打开的项目绝不能在重试时重新创建。
    const pending = queue.current
      ? queue.current.then(previous => saveProject({ ...project, revision: previous.revision }))
      : addProject(project)
    trackSave(pending)
  }

  function trackSave(pending: Promise<Project>) {
    setSave('pending')
    queue.current = pending
    pending.then(saved => {
      if (!lastSaved.current) history.replaceState(null, '', projectUrl(saved))
      // 后续写入可能失败。重试必须基于本页最后一次成功提交的版本。
      lastSaved.current = saved
      if (pending !== queue.current) return
      draft.current = null
      setView({ page: 'workbench', project: saved })
      setSave('saved')
    }, error => {
      if (pending !== queue.current) return
      queue.current = lastSaved.current && Promise.resolve(lastSaved.current)
      failed(error)
    })
  }

  const recovery = view?.page === 'workbench' && save !== 'pending' && save !== 'saved' && (
    <aside className="save-warning">
      <p role={save === 'failed' ? undefined : 'alert'}>{save === 'outdated' ? upgrade : warning[save]}</p>
      <BackupButton project={view.project} />
      {save === 'failed' && <button onClick={() => persist(view.project)}>重试保存</button>}
      {save === 'conflict' && (
        <button disabled={reload === 'loading'} onClick={loadLatest}>
          {reload === 'loading' ? '正在加载…' : '加载最新版'}
        </button>
      )}
      {save === 'conflict' && reload === 'failed' && <p role="alert">无法读取最新版，已保留本页内容，请重试。</p>}
    </aside>
  )

  const content = (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/kiln.svg" alt="" width={32} height={32} />
          图铸 <span>IconKiln</span>
        </div>
        {view?.page === 'workbench' && <WorkbenchHeader project={view.project} save={save} />}
        {view?.page === 'workbench' && <ModelSettings />}
      </header>

      {recovery}
      {!view && upgrade && <main role="alert">{upgrade}<button onClick={() => location.reload()}>重试</button></main>}
      {!view && !upgrade && (save === 'failed' ? (
        <main role="alert">
          <h1>无法读取本机项目</h1>
          <p>请检查浏览器的存储权限后重试。也可以在临时模式下从空白项目开始。</p>
          <p>临时改动只保留在此页，刷新或离开会丢失。可下载项目备份带走。</p>
          <div>
            <button onClick={() => location.reload()}>重试</button>
            <button onClick={() => {
              setView({ page: 'workbench', project: createProject('临时项目') })
              setSave('temporary')
            }}>进入临时模式</button>
          </div>
        </main>
      ) : <main role="status">正在读取本机项目…</main>)}
      {view?.page === 'workbench' && <Workbench project={view.project} refreshCandidates={refreshProject}
        sourceSession={{
          projectDeleted: save === 'deleted',
          refresh: () => refreshProject(true), commit: canEdit ? commitSource : undefined,
          recovery: save === 'conflict' || save === 'failed' || save === 'outdated' ? recovery : null,
        }}
        onEdit={canEdit ? edit : undefined} />}
      {view?.page === 'list' && <ProjectList projects={view.projects} />}

      <footer>
        <HardDrive size={16} aria-hidden="true" />
        {save === 'temporary'
          ? '临时项目不会自动写入本机，也不会合并到原项目。'
          : '项目仅保存在当前浏览器。更换设备或浏览器、清除站点数据或结束隐私会话前，可在项目列表下载项目备份，以免丢失改动。'}
        <a href="/THIRD-PARTY.txt" target="_blank" rel="noreferrer">第三方许可</a>
      </footer>
    </div>
  )
  return view?.page === 'workbench' ? <ModelSession key={view.project.id} projectId={view.project.id}>{content}</ModelSession> : content
}
