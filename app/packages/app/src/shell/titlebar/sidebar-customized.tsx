import { Schema } from "effect"
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  mapArray,
  on,
  onCleanup,
  Show,
  untrack,
  type JSX,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useNavigate } from "@solidjs/router"
import { useQueries } from "@tanstack/solid-query"
import type { SessionInfo } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Loader } from "@opencode/ui/loader"
import { Menu } from "@opencode/ui/menu"
import { displayName } from "@opencode/ui/project-avatar"
import { HOME_SESSION_PAGE_LIMIT } from "@/home/sessions/index"
import { homeSessionsQuery } from "@/home/sessions/queries"
import { useLanguage } from "@/runtime/i18n/language"
import { Persistence } from "@/runtime/persistence/schema"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import type { Project } from "@/runtime/server/types"
import { SubagentStatusIcon } from "@/session/composer/subagent-bar"
import { createSubagentStop } from "@/session/stop-subagent"
import {
  subagentActivity,
  subagentFinished,
  subagentStatusKey,
  type SubagentActivity,
  type SubagentStatus,
} from "@/session/subagent-status"
import { createSubagentStatus } from "@/session/use-subagent-status"
import { projectSettingsKey, useSettings } from "@/settings/model"
import { sessionStatus } from "@/shell/layout/project-avatar-state"
import { sessionHref } from "@/shell/routes/session"
import { useLayout } from "@/shell/state/layout"
import { withoutPinned } from "@/shell/tabs/pins"
import { createProjectSessionActions } from "@/shell/tabs/project-sessions"
import { tabKey, useTabs, type SessionTab, type Tab } from "@/shell/tabs/tabs"
import { PinnedArea, PinToggleItem, usePins, type PinnedTree } from "./pinned-area"
import { ProjectSessionRow } from "./project-session-row"
import { isSidebarSessionActivity, mergeSidebarSessions } from "./sidebar-sessions"
import { setSidebarTreeShown } from "./sidebar-tree"
import { syncInactiveSession, type TabStripLeading, type TabStripSection } from "./tab-strip"
import { SidebarViewMenu } from "./sidebar-view-menu"
import {
  SIDEBAR_GROUPINGS,
  SIDEBAR_ORDERINGS,
  sidebarView,
  type SidebarFilterKind,
  type SidebarFilters,
  type SidebarGroup,
  type SidebarRow,
  type SidebarStatus,
  type SidebarViewState,
} from "./sidebar-view"
import "./tab-nav.css"

const ViewState = Persistence.struct({
  grouping: Schema.Literals(SIDEBAR_GROUPINGS),
  ordering: Schema.Literals(SIDEBAR_ORDERINGS),
  show: Persistence.struct({
    recent: Schema.Boolean,
    serverLabels: Schema.Boolean,
  }),
  // MoruDesk: `show.subagents` was off unless turned on, and was saved with every other choice here. Under a name of
  // its own, the tree shows for everyone who has not turned it off.
  subagentTree: Schema.Boolean,
  collapsed: Persistence.record(Schema.Boolean),
})

const DEFAULT_VIEW: typeof ViewState.Type = {
  grouping: "project",
  // MultiCode: newest first inside each project.
  ordering: "updated",
  show: { recent: true, serverLabels: true },
  subagentTree: true,
  collapsed: {},
}

/** Customize's saved Show subagents choice, for New navigation's first-enable seeding. */
export function createCustomizedSubagents() {
  const [view] = persisted(Persist.global("sidebar.view"), ViewState, DEFAULT_VIEW)

  return () => view.subagentTree
}

const RECENT_STEP = 5

// One ungrouped list holds every project's sessions, so it shows more before "Show more".
const RECENT_STEP_UNGROUPED = 10

type Row = SidebarRow & {
  conn: ServerConnection.Any | undefined
  tab: Tab | undefined
  session: SessionInfo | undefined
  project: Project | undefined
}

type SectionFooter = { type: "group" | "row"; key: string }

type SectionPlan = {
  key: string
  tabs: Tab[]
  /** The key of the group the header shows. */
  header: string | undefined
  hideAvatars: boolean
  footer: SectionFooter | undefined
}

function sameList<T>(a: readonly T[] | undefined, b: readonly T[] | undefined) {
  return a === b || (!!a && !!b && a.length === b.length && a.every((item, index) => item === b[index]))
}

function samePlans(a: SectionPlan[], b: SectionPlan[]) {
  return (
    a.length === b.length &&
    a.every((plan, index) => {
      const other = b[index]

      return (
        plan.key === other.key &&
        plan.header === other.header &&
        plan.hideAvatars === other.hideAvatars &&
        plan.footer?.type === other.footer?.type &&
        plan.footer?.key === other.footer?.key &&
        sameList(plan.tabs, other.tabs)
      )
    })
  )
}

export type SidebarStripGrouping = {
  sections: TabStripSection[]
  tabFooter?: (tab: Tab) => JSX.Element | undefined
  tabLabel?: (tab: Tab) => string | undefined
  tabMenu?: (tab: SessionTab) => JSX.Element
  tabContextMenu?: (tab: Tab) => JSX.Element | undefined
  tabMuted?: (tab: SessionTab) => boolean
  /** MoruDesk: false while another row, such as a subagent's, is the open one. */
  highlightActive?: () => boolean
  /** MoruDesk: what pressing a tab opens, when it is not the tab as it is. */
  target?: (tab: Tab) => Tab
  leading?: TabStripLeading
}

/**
 * The "Customize" vertical sidebar: open tabs and recent sessions from every server, grouped, sorted and filtered.
 * MultiCode: pinned sessions have a section of their own above them, which the grouping and filters leave alone.
 */
export function SidebarCustomized(props: {
  currentTab: Tab | undefined
  onNewSession: () => void
  children: (strip: SidebarStripGrouping) => JSX.Element
}) {
  const language = useLanguage()

  const global = useGlobal()

  const servers = useServers()

  const settings = useSettings()

  const tabs = useTabs()

  const layout = useLayout()

  const actions = createProjectSessionActions()

  const subagentStop = createSubagentStop()
  const pins = usePins()

  const [hints, setHints] = createSignal(false)

  createSidebarActivityListener()

  const navigate = useNavigate()

  let element: HTMLDivElement | undefined

  const [view, setView] = persisted(Persist.global("sidebar.view"), ViewState, DEFAULT_VIEW)

  // Filters narrow the list for this window only; they reset on reload.
  const [local, setLocal] = createStore<{
    filters: SidebarFilters
    limits: Record<string, number>
    unfolded: Record<string, boolean | undefined>
    full: Record<string, boolean | undefined>
  }>({
    filters: { status: [], server: [], project: [] },
    limits: {},
    unfolded: {},
    full: {},
  })

  const connected = createMemo(() =>
    servers.visible.filter((conn) => {
      const ctx = global.serverCtx(ServerConnection.key(conn))

      return ctx?.sdk.connection.status() === "connected"
    }),
  )

  const connOf = (server: string) => global.servers.list().find((conn) => ServerConnection.key(conn) === server)

  const ctxOf = (server: string) => {
    const conn = connOf(server)

    return conn ? global.serverCtx(ServerConnection.key(conn)) : undefined
  }

  const recentQueries = useQueries(() => ({
    queries: connected().map((conn) => homeSessionsQuery(conn, ctxOf(ServerConnection.key(conn)))),
  }))

  // Server groupings only separate anything once a second server is added; the saved choice returns with it.
  const grouping = () =>
    servers.visible.length > 1 || (view.grouping !== "server" && view.grouping !== "server-project")
      ? view.grouping
      : "project"

  const state = (): SidebarViewState => ({
    grouping: grouping(),
    ordering: view.ordering,
    show: { ...view.show, subagents: view.subagentTree },
    filters: local.filters,
    collapsed: view.collapsed,
    unfolded: local.unfolded,
    full: local.full,
  })

  // Status is the one per-row read that walks the whole session store, so only work it out when it changes the view.
  const needsStatus = () => view.ordering === "attention" || local.filters.status.length > 0

  const status = (ctx: ServerCtx | undefined, session: SessionInfo | undefined): SidebarStatus => {
    if (!ctx || !session || !needsStatus()) return "idle"

    return sessionStatus(ctx, session.id, {
      root: !session.parentID,
      autoApprove: settings.permissions.autoApproves(projectSettingsKey(ctx.sdk.scope, session.projectID)),
      snapshot: session,
    })
  }

  const sessionRowKey = (server: string, sessionID: string) => `${server}\u0000${sessionID}`

  // MoruDesk: what the tree of subagents needs from each connected server.
  const trees = mapArray(
    () => (view.subagentTree ? connected() : []),
    (conn) => {
      const server = ServerConnection.key(conn)
      const ctx = untrack(() => ctxOf(server))

      if (!ctx) return

      // The jobs come first: they tell which sessions may hold a request.
      const load = (id: string) =>
        void ctx.data.job
          .sync(id)
          .catch(() => undefined)
          .then(() => syncInactiveSession(ctx, id))

      // The list above holds main sessions only. One page of the newest of any kind tells which have subagents; the
      // rest load as their session is opened or unfolded.
      void ctx.sdk.api.session
        .list({ limit: HOME_SESSION_PAGE_LIMIT, order: "desc", archived: false })
        .then((page) =>
          batch(() =>
            ctx.data.session
              .apply(page.data, { reloads: true })
              .filter((session) => session.parentID && !ctx.data.session.get(session.id))
              .forEach(ctx.data.session.remember),
          ),
        )
        // A command left in the background may wait for approval in a conversation where no turn is running.
        .then(() => ctx.sdk.api.experimental.job.list({ status: "running" }))
        .then((jobs) =>
          new Set(
            jobs
              .map((job) => (job.kind === "subagent" ? job.childSessionID : job.sessionID))
              .filter((id) => ctx.data.session.get(id)?.parentID)
              .map(ctx.data.session.root),
          ).forEach(load),
        )
        .catch(() => undefined)

      // One that has yet to start is known only from the jobs, and one that asks only from its requests.
      const working = createMemo(
        () => [
          ...new Set(
            ctx.data.session
              .active()
              .filter((id) => ctx.data.session.get(id)?.parentID)
              .map(ctx.data.session.root),
          ),
        ],
        [],
        { equals: sameList },
      )

      createEffect(() => working().forEach((id) => untrack(() => load(id))))

      return { server, statusOf: createSubagentStatus(ctx, settings) }
    },
  )

  const statusReaders = createMemo(
    () =>
      new Map<string, ReturnType<typeof createSubagentStatus>>(
        trees().flatMap((item) => (item ? [[item.server, item.statusOf]] : [])),
      ),
  )

  const subagentStatus = (server: string, sessionID: string) => statusReaders().get(server)?.(sessionID)

  // One in the queue is one of many alike, so it counts towards the limit.
  const underway = (status: SubagentStatus | undefined) => !subagentFinished(status) && status !== "queued"

  // The open session and those above it, by row key: the open one first.
  const viewed = createMemo(
    () => {
      const route = layout.route()

      if (route.type !== "session") return []
      const data = ctxOf(route.server)?.data
      const seen = new Set<string>()
      let id: string | undefined = route.sessionId

      while (id && !seen.has(id)) {
        seen.add(id)
        id = data?.session.get(id)?.parentID
      }

      return [...seen].map((id) => sessionRowKey(route.server, id))
    },
    [],
    { equals: sameList },
  )

  const rows = createMemo<Row[]>(() => {
    const current = props.currentTab

    const isActive = (server: string, sessionID: string) =>
      current?.type === "session" && current.server === server && current.sessionId === sessionID

    const openRows = tabs.visible.map((tab, order): Row => {
      const ctx = ctxOf(tab.server)

      if (tab.type === "draft") {
        return {
          key: tabKey(tab),
          server: tab.server,
          projectID: ctx?.projects.forDirectory(tab.directory)?.id,
          project: ctx?.projects.forDirectory(tab.directory),
          open: true,
          active: current === tab,
          parentKey: undefined,
          keep: false,
          status: "idle",
          updated: 0,
          created: 0,
          order,
          conn: connOf(tab.server),
          tab,
          session: undefined,
        }
      }

      const session = ctx?.data.session.get(tab.sessionId)

      const directory = session?.location.directory ?? tabs.info[tabKey(tab)]?.directory

      const project = session
        ? ctx?.projects.forSession(session)
        : directory
          ? ctx?.projects.forDirectory(directory)
          : undefined

      return {
        key: sessionRowKey(tab.server, tab.sessionId),
        server: tab.server,
        projectID: project?.id,
        project,
        open: true,
        active: isActive(tab.server, tab.sessionId),
        parentKey: undefined,
        keep: false,
        status: status(ctx, session),
        updated: session?.time.updated ?? 0,
        created: session?.time.created ?? 0,
        order,
        conn: connOf(tab.server),
        tab,
        session,
      }
    })

    const openKeys = new Set(openRows.map((row) => row.key))

    const sessionRows = connected().flatMap((conn, index) => {
      const server = ServerConnection.key(conn)

      const ctx = ctxOf(server)

      if (!ctx) return []
      const recent = recentQueries[index]?.data?.() ?? []

      // `apply` drops sessions being deleted or already deleted and projects live archive events onto cached indexes.
      const indexed = ctx.data.session
        .apply(mergeSidebarSessions(recent, ctx.data.session.known()))
        .filter((session) => session.time.archived === undefined)

      const children = view.subagentTree
        ? ctx.data.session.list().filter((session) => !!session.parentID && session.time.archived === undefined)
        : []

      return [...indexed, ...children].flatMap((session): Row[] => {
        const key = sessionRowKey(server, session.id)

        if (openKeys.has(key)) return []
        const project = ctx.projects.forSession(session)

        return [
          {
            key,
            server,
            projectID: project?.id,
            project,
            open: false,
            active: isActive(server, session.id),
            parentKey: session.parentID ? sessionRowKey(server, session.parentID) : undefined,
            keep: !!session.parentID && (viewed().includes(key) || underway(subagentStatus(server, session.id))),
            status: status(ctx, session),
            updated: session.time.updated,
            created: session.time.created,
            order: 0,
            conn,
            tab: undefined,
            session,
          },
        ]
      })
    })

    return [...openRows, ...sessionRows]
  })

  const childrenByKey = createMemo(() => Map.groupBy(rows(), (row) => row.parentKey))

  /** The sessions and every subagent anywhere below them, by row key. */
  const withBelow = (keys: Iterable<string>) => {
    const seen = new Set(keys)

    // A set visits what is added to it on the way.
    for (const parent of seen) for (const row of childrenByKey().get(parent) ?? []) seen.add(row.key)

    return seen
  }

  // MoruDesk: a pinned session takes its subagents along to its own section, where filters do not reach.
  const pinnedKeys = createMemo(() => withBelow(pins.shown()))

  const result = createMemo(() => sidebarView(withoutPinned(rows(), pinnedKeys()), state()))

  const pinnedResult = createMemo(() =>
    sidebarView(
      rows().filter((row) => pinnedKeys().has(row.key)),
      {
        ...state(),
        grouping: "none",
        show: { ...state().show, recent: true },
        filters: { status: [], server: [], project: [] },
        collapsed: {},
      },
    ),
  )

  const treeOf = (key: string) => result().trees.get(key) ?? pinnedResult().trees.get(key)

  // MoruDesk: a tree unfolds by itself as its session is opened or something below it works, and then stays as it is,
  // so no row moves away once its work is done. Folding one by hand holds until the window reloads.
  createEffect(() => {
    const keys = rows().flatMap((row) => (row.keep && row.parentKey ? [row.parentKey] : []))
    const wanted = new Set([...keys, ...viewed()])

    untrack(() =>
      batch(() =>
        wanted.forEach((key) => {
          if (local.unfolded[key] === undefined) setLocal("unfolded", key, true)
        }),
      ),
    )
  })

  const unfoldedKeys = createMemo(
    () => [...result().trees, ...pinnedResult().trees].flatMap(([key, tree]) => (tree.unfolded ? [key] : [])),
    [],
    { equals: sameList },
  )

  createEffect(() =>
    unfoldedKeys().forEach((key) => {
      const [server, sessionID] = key.split("\u0000")

      untrack(
        () =>
          void ctxOf(server)
            ?.data.session.sync(sessionID, { children: true })
            .catch(() => undefined),
      )
    }),
  )

  const groups = createMemo(() => result().groups.flatMap((group) => [group, ...(group.children ?? [])]))

  const visibleRows = () => groups().flatMap((group) => group.rows)

  // A project that spans servers takes its name and icon from the current server's copy when there is one.
  const projectLabels = createMemo(() => {
    const byID = new Map<string, Project>()

    servers.visible.forEach((conn) => {
      ctxOf(ServerConnection.key(conn))
        ?.projects.list()
        .forEach((project) => {
          if (!byID.has(project.id) || servers.current(conn)) byID.set(project.id, project)
        })
    })

    return byID
  })

  const serverOptions = () =>
    servers.visible.map((conn) => ({ key: ServerConnection.key(conn), label: servers.label(conn) }))

  const projectOptions = () =>
    [...projectLabels().values()].map((project) => ({ id: project.id, label: displayName(project) }))

  const showLabel = (row: Row, group: SidebarGroup<Row> | undefined) => {
    if (!view.show.serverLabels || !row.conn) return

    if (group && group.kind !== "all" && !group.spansServers) return

    return servers.tag(row.conn)
  }

  const rowByKey = createMemo(
    () =>
      new Map([...visibleRows(), ...pinnedResult().groups.flatMap((group) => group.rows)].map((row) => [row.key, row])),
  )

  const groupByKey = createMemo(() => new Map(groups().map((group) => [group.key, group])))

  const groupByRow = createMemo(
    () => new Map(groups().flatMap((group) => group.rows.map((row) => [row.key, group] as const))),
  )

  const groupOf = (key: string) => groupByRow().get(key)

  // Every row whose top-level ancestor is an open tab renders under that tab; the rest render in the group's footer.
  const anchorOf = (row: Row, byKey: Map<string, Row>): Row => {
    const parent = row.parentKey ? byKey.get(row.parentKey) : undefined

    return parent ? anchorOf(parent, byKey) : row
  }

  const depthOf = (row: Row, byKey: Map<string, Row>): number => {
    const parent = row.parentKey ? byKey.get(row.parentKey) : undefined

    return parent ? depthOf(parent, byKey) + 1 : 0
  }

  const openSession = (row: Row) => {
    if (!row.conn || !row.session) return
    const session = row.session

    // MoruDesk: a subagent opens in its main session's tab, as from its card, rather than in one of its own.
    if (session.parentID) {
      const server = ServerConnection.key(row.conn)
      const root = ctxOf(server)?.data.session.root(session.id) ?? session.parentID
      const tab = tabs.sessionTab(server, root)

      if (tab?.type !== "session")
        return tabs.previewSession({
          server,
          sessionId: root,
          routeSessionId: session.id,
          routeParentId: session.parentID,
        })
      tabs.rememberSessionRoute(tab, session.id, session.parentID)

      return navigate(sessionHref(server, session.id))
    }

    actions.openProjectSession(row.conn, row.project?.worktree ?? row.session.location.directory, row.session, {
      preview: true,
    })
  }

  // Rows outside a project group carry their project's avatar, as open tabs always do; subagents follow their parent.
  const avatarOf = (row: Row, group: SidebarGroup<Row> | undefined) => {
    if (group?.kind === "project" || row.parentKey || !row.projectID) return

    return projectLabels().get(row.projectID) ?? row.project
  }

  // MoruDesk: the open session, when it has a row of its own here besides its tab.
  const viewedRow = createMemo(() => {
    const key = viewed()[0]

    return key && rowByKey().get(key)?.parentKey ? key : undefined
  })

  createEffect(
    on(viewedRow, (key) => {
      if (!key) return
      queueMicrotask(() =>
        element?.querySelector(`[data-session-row="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "nearest" }),
      )
    }),
  )

  // Unfinished subagents anywhere below a session. Those directly below it stop the rest with them.
  const unfinishedBelow = (key: string) => {
    const below = withBelow([key])

    return rows().filter(
      (row) => row.key !== key && below.has(row.key) && !subagentFinished(subagentStatus(row.server, idOf(row.key))),
    )
  }

  const idOf = (key: string) => key.split("\u0000")[1]

  const stopRow = (key: string) => {
    const [server, sessionID] = key.split("\u0000")
    const ctx = ctxOf(server)

    if (ctx) void subagentStop.stop(ctx, sessionID)
  }

  const stopBelowItem = (key: string) => {
    const below = unfinishedBelow(key)

    if (below.length === 0) return

    return (
      <Menu.Item onSelect={() => below.filter((row) => row.parentKey === key).forEach((row) => stopRow(row.key))}>
        {language.t("multicode.subagent.stopBelow", { count: below.length })}
      </Menu.Item>
    )
  }

  const activityText = (activity: SubagentActivity) => {
    if ("text" in activity) return activity.text

    // Tools that are not listed go by their own name.
    const title = (
      {
        read: "ui.tool.read",
        list: "ui.tool.list",
        shell: "ui.tool.shell",
        execute: "ui.tool.execute",
        edit: "ui.messagePart.title.edit",
        write: "ui.messagePart.title.write",
        patch: "ui.tool.patch",
        webfetch: "ui.tool.fetch",
        websearch: "ui.tool.searchWeb",
        subagent: "ui.tool.agent.default",
      } as const
    )[activity.tool]

    return [title ? language.t(title) : activity.tool, activity.about].filter(Boolean).join(" ")
  }

  // What it does now, or what it said last. A transcript this window has not seen yet leaves the status alone.
  const detail = (row: Row, status: SubagentStatus | undefined) => {
    const id = idOf(row.key)
    const word = status ? language.t(subagentStatusKey(status)) : undefined

    if (status !== "running" && status !== "succeeded") return word
    const activity = subagentActivity(ctxOf(row.server)?.data.session.message.list(id) ?? [])

    return (activity && activityText(activity)) || word
  }

  function TreeToggle(toggleProps: { rowKey: string; depth: number; trailing?: boolean }) {
    const tree = () => treeOf(toggleProps.rowKey)

    return (
      <Show when={tree()}>
        <button
          type="button"
          data-slot="sidebar-tree-toggle"
          class="absolute top-1 flex size-5 items-center justify-center rounded-[4px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover"
          style={
            toggleProps.trailing
              ? { "inset-inline-end": "28px" }
              : { "inset-inline-start": `${8 + toggleProps.depth * 14}px` }
          }
          aria-expanded={!!tree()?.unfolded}
          aria-label={language.t(tree()?.unfolded ? "multicode.subagent.fold" : "multicode.subagent.unfold")}
          onClick={() => setLocal("unfolded", toggleProps.rowKey, !tree()?.unfolded)}
        >
          <Icon name={tree()?.unfolded ? "chevron-down" : "chevron-right"} size="small" class="rtl:-scale-x-100" />
        </button>
      </Show>
    )
  }

  // Rows render from their key and read the live row, so a session update changes props in place instead of rebuilding them.
  function SessionRowItem(rowProps: { rowKey: string; flat?: boolean }) {
    const row = () => rowByKey().get(rowProps.rowKey)

    const item = () => {
      const value = row()

      return value?.session && value.conn ? { row: value, session: value.session, conn: value.conn } : undefined
    }

    const group = () => groupOf(rowProps.rowKey)

    const depth = () => {
      const value = row()

      return rowProps.flat || !value ? 0 : depthOf(value, rowByKey())
    }

    // MoruDesk: only a subagent has a status of its own to say; a main session keeps its marks.
    const subagent = createMemo(() => {
      const value = row()

      if (!value?.parentKey) return
      const status = subagentStatus(value.server, idOf(value.key))

      return { status, unfinished: !subagentFinished(status) }
    })

    return (
      <Show when={item()}>
        {(value) => (
          <>
            <div data-slot="sidebar-tree-row" data-session-row={rowProps.rowKey} class="relative shrink-0">
              <ProjectSessionRow
                server={ServerConnection.key(value().conn)}
                session={value().session}
                openTab={false}
                active={viewedRow() ? viewedRow() === rowProps.rowKey : value().row.active}
                label={value().row.parentKey ? undefined : showLabel(value().row, group())}
                depth={depth()}
                flush={group()?.kind === "project" || pinnedKeys().has(rowProps.rowKey)}
                project={avatarOf(value().row, group())}
                detail={subagent() ? detail(value().row, subagent()?.status) : undefined}
                attention={subagent()?.status === "attention" || subagent()?.status === "attentionBelow"}
                mark={
                  subagent()?.status && subagent()?.status !== "succeeded" ? (
                    <SubagentStatusIcon status={subagent()?.status} />
                  ) : undefined
                }
                menuItems={() =>
                  subagent()?.unfinished ? (
                    <Menu.Item onSelect={() => stopRow(rowProps.rowKey)}>
                      {language.t("session.running.stop.subagent")}
                    </Menu.Item>
                  ) : (
                    stopBelowItem(rowProps.rowKey)
                  )
                }
                onOpen={() => openSession(value().row)}
              />
              <Show when={!rowProps.flat}>
                <TreeToggle
                  rowKey={rowProps.rowKey}
                  depth={depth()}
                  trailing={depth() === 0 && group()?.kind !== "project"}
                />
              </Show>
              <Show when={subagent()?.unfinished}>
                <IconButton
                  type="button"
                  data-slot="sidebar-tree-stop"
                  size="small"
                  variant="ghost-muted"
                  class="absolute end-1.5 top-1/2 -translate-y-1/2"
                  icon={subagentStop.stopping(value().session.id) ? <Loader /> : <Icon name="close" />}
                  aria-disabled={subagentStop.stopping(value().session.id)}
                  aria-label={language.t("session.running.stop.subagent")}
                  onClick={() => stopRow(rowProps.rowKey)}
                />
              </Show>
            </div>
            <For
              each={
                rowProps.flat ? [] : (result().more.get(rowProps.rowKey) ?? pinnedResult().more.get(rowProps.rowKey))
              }
            >
              {(more) => (
                <Button
                  variant="ghost-muted"
                  size="small"
                  class="self-start"
                  style={{ "margin-inline-start": `${23 + more.depth * 14}px` }}
                  onClick={() => setLocal("full", more.parentKey, true)}
                >
                  {language.t("navigation.subagents.viewAll", { count: more.count })}
                </Button>
              )}
            </For>
          </>
        )}
      </Show>
    )
  }

  // A collapsed group keeps the current session visible below its header.
  const activeRecent = (group: SidebarGroup<Row>): SectionFooter | undefined => {
    const row = group.rows.find((item) => item.active && !item.open)

    return row ? { type: "row", key: row.key } : undefined
  }

  /** The rows a group lists below its open tabs. */
  const footerOf = (groupKey: string) => {
    const group = groupByKey().get(groupKey)

    if (!group) return { keys: [], more: false, limit: 0, step: 0 }

    const footerRows = group.rows.filter((row) => !anchorOf(row, rowByKey()).open)

    const topLevel = footerRows.filter((row) => anchorOf(row, rowByKey()) === row)

    const step = group.kind === "all" ? RECENT_STEP_UNGROUPED : RECENT_STEP

    const limit = local.limits[group.key] ?? step

    const shown = new Set(topLevel.slice(0, limit))

    return {
      keys: footerRows.filter((row) => shown.has(anchorOf(row, rowByKey()))).map((row) => row.key),
      more: topLevel.length > limit,
      limit,
      step,
    }
  }

  function GroupFooter(footerProps: { groupKey: string }) {
    const footer = createMemo(() => footerOf(footerProps.groupKey), undefined, {
      equals: (a, b) => sameList(a.keys, b.keys) && a.more === b.more && a.limit === b.limit && a.step === b.step,
    })

    return (
      <>
        <For each={footer().keys}>{(key) => <SessionRowItem rowKey={key} />}</For>
        <Show when={footer().more}>
          <Button
            variant="ghost-muted"
            size="small"
            class="ms-[23px] self-start"
            onClick={() => setLocal("limits", footerProps.groupKey, footer().limit + footer().step)}
          >
            {language.t("sidebar.organize.showMore")}
          </Button>
        </Show>
      </>
    )
  }

  const leafPlan = (group: SidebarGroup<Row>): SectionPlan => ({
    key: group.key,
    tabs: group.rows.flatMap((row) => (row.open && row.tab && (!group.collapsed || row.active) ? [row.tab] : [])),
    header: group.kind === "all" ? undefined : group.key,
    hideAvatars: group.kind === "project",
    footer: group.collapsed ? activeRecent(group) : { type: "group", key: group.key },
  })

  // Only the shape of the sidebar lives here. Headers and footers read their data live, so a session update that
  // leaves the shape alone keeps every header and row mounted, with its hover, focus, menus and dialogs.
  const plans = createMemo(
    () =>
      result().groups.flatMap((group): SectionPlan[] => {
        if (!group.children) return [leafPlan(group)]

        // Server → Project keeps every row at one inset: the server reads as a section label above its projects.
        if (!group.collapsed)
          return [
            { key: group.key, tabs: [], header: group.key, hideAvatars: false, footer: undefined },
            ...group.children.map(leafPlan),
          ]

        const active = group.children.find((child) => child.rows.some((row) => row.active))

        return [
          {
            key: group.key,
            tabs: active ? active.rows.flatMap((row) => (row.active && row.open && row.tab ? [row.tab] : [])) : [],
            header: group.key,
            hideAvatars: false,
            footer: active ? activeRecent(active) : undefined,
          },
        ]
      }),
    undefined,
    { equals: samePlans },
  )

  const sections = createMemo(() =>
    plans().map(
      (plan): TabStripSection => ({
        key: plan.key,
        tabs: plan.tabs,
        header: plan.header ? <GroupHeader groupKey={plan.header} /> : undefined,
        hideAvatars: plan.hideAvatars,
        footer:
          plan.footer?.type === "group" ? (
            <GroupFooter groupKey={plan.footer.key} />
          ) : plan.footer ? (
            <SessionRowItem rowKey={plan.footer.key} flat />
          ) : undefined,
      }),
    ),
  )

  // Row keys of the sessions that render under each open tab or pinned session (its subagents).
  const tabChildren = createMemo(
    () => {
      const out = new Map<string, string[]>()

      ;[...result().groups, ...pinnedResult().groups].forEach((parent) => {
        if (parent.collapsed) return
        ;(parent.children ?? [parent]).forEach((group) => {
          if (group.collapsed) return

          group.rows.forEach((row) => {
            const anchor = anchorOf(row, rowByKey())

            if (anchor !== row && (anchor.open || pinnedKeys().has(anchor.key)))
              out.set(anchor.key, [...(out.get(anchor.key) ?? []), row.key])
          })
        })
      })

      return out
    },
    undefined,
    { equals: (a, b) => a.size === b.size && [...a].every(([key, keys]) => sameList(keys, b.get(key))) },
  )

  const treeFooter = (key: string) => {
    const children = createMemo(() => tabChildren().get(key), undefined, { equals: sameList })
    const tree = createMemo(() => !!treeOf(key) && !groupOf(key)?.collapsed)

    if (!tree()) return

    return (
      <>
        <TreeToggle rowKey={key} depth={0} trailing={!pinnedKeys().has(key) && groupOf(key)?.kind !== "project"} />
        <For each={children()}>{(key) => <SessionRowItem rowKey={key} />}</For>
      </>
    )
  }

  const tabFooter = (tab: Tab) =>
    tab.type === "session" ? treeFooter(sessionRowKey(tab.server, tab.sessionId)) : undefined

  const tabMenu = (tab: SessionTab) => stopBelowItem(sessionRowKey(tab.server, tab.sessionId))

  // MoruDesk: with its subagents in rows of their own, a session's tab opens the session itself, not the subagent that
  // was open in it last.
  const target = (tab: Tab): Tab => {
    if (tab.type !== "session" || !treeOf(sessionRowKey(tab.server, tab.sessionId))) return tab
    tabs.rememberSessionRoute(tab, tab.sessionId)

    return { ...tab, routeSessionId: undefined, routeParentId: undefined }
  }

  createEffect(() => {
    const current = props.currentTab
    const key = current && tabKey(current)

    // A session opened from the list without a tab of its own keeps its row there.
    const row = current?.type === "session" ? sessionRowKey(current.server, current.sessionId) : undefined

    setSidebarTreeShown(
      view.subagentTree &&
        settings.appearance.sidebarOpen() &&
        ((!!current && pins.holds(current)) ||
          plans().some(
            (plan) =>
              plan.footer?.type === "group" &&
              (plan.tabs.some((tab) => tabKey(tab) === key) || (!!row && footerOf(plan.footer.key).keys.includes(row))),
          )),
    )
  })
  onCleanup(() => setSidebarTreeShown(false))

  const tabLabel = (tab: Tab) => {
    const key = tab.type === "session" ? sessionRowKey(tab.server, tab.sessionId) : tabKey(tab)

    const row = rows().find((item) => item.key === key)

    return row ? showLabel(row, groupOf(key)) : undefined
  }

  function GroupHeader(headerProps: { groupKey: string }) {
    // A tab opened in a transition has its group only inside that transition. A project update that lands meanwhile
    // recomputes this header without the group, so it keeps the last one until `plans` drops the header.
    const group = createMemo<SidebarGroup<Row> | undefined>((last) => groupByKey().get(headerProps.groupKey) ?? last)

    return <Show when={group()}>{(value) => <GroupHeaderView group={value()} />}</Show>
  }

  function GroupHeaderView(headerProps: { group: SidebarGroup<Row> }) {
    const group = () => headerProps.group

    const section = () => !!group().children

    const project = () => (group().kind === "project" ? projectLabels().get(group().id) : undefined)

    const label = () => {
      if (group().kind === "server") {
        const conn = connOf(group().id)

        return conn ? servers.label(conn) : group().id
      }

      const value = project()

      return value ? displayName(value) : language.t("sidebar.view.other")
    }

    const groupIcon = () => {
      if (group().kind === "server") return "server"

      if (!project()) return "outline-dots"

      return group().collapsed ? "folder" : "folder-open"
    }

    // A new session starts in the project on this group's server, or on the current server when it spans several.
    const newSession = () => {
      const value = project()

      if (!value) return

      const copy = (conn: ServerConnection.Any) =>
        ctxOf(ServerConnection.key(conn))
          ?.projects.list()
          .find((item) => item.id === value.id)

      const owners = connected().filter((conn) => copy(conn))

      const server = group().server

      const conn = (server ? connOf(server) : undefined) ?? owners.find(servers.current) ?? owners[0]

      if (conn) actions.openProjectNewSession(conn, copy(conn)?.worktree ?? value.worktree)
    }

    return (
      <div
        data-slot="sidebar-project-row"
        class="group/sidebar-group relative mt-2 flex min-w-0 shrink-0 items-center rounded-[6px] pe-1 first:mt-0"
        classList={{
          "h-7 hover:bg-v2-overlay-simple-overlay-hover has-[:focus-visible]:bg-v2-overlay-simple-overlay-hover":
            !section(),
          "h-6": section(),
        }}
        data-sidebar-group={group().key}
      >
        <button
          type="button"
          class="flex h-full min-w-0 flex-1 cursor-default items-center gap-2 rounded-[6px] bg-transparent px-2 text-start leading-[var(--line-height-compact)] focus-visible:outline-none"
          classList={{
            // MultiCode: a project reads as a small, quiet label, so it stands apart from the sessions below it.
            "text-[12px] text-v2-text-text-faint [font-weight:440] group-hover/sidebar-group:text-v2-text-text-muted focus-visible:text-v2-text-text-muted":
              !section(),
            "text-[12px] font-medium text-v2-text-text-faint hover:text-v2-text-text-muted focus-visible:text-v2-text-text-muted":
              section(),
          }}
          aria-expanded={!group().collapsed}
          onClick={() => setView("collapsed", group().key, !view.collapsed[group().key])}
        >
          {/* MultiCode: the folder fills the menu's icon column, so names line up with the menu's labels above. */}
          <Icon name={groupIcon()} class="shrink-0" />
          <span class="min-w-0 truncate" dir="auto">
            {label()}
          </span>
          {/* MultiCode: a folded group always shows its arrow; an unfolded one shows it under the pointer. */}
          <Icon
            name="chevron-down"
            size="small"
            class="-ms-1 shrink-0 transition-[transform,opacity] duration-[120ms] ease-out motion-reduce:transition-none"
            classList={{
              "-rotate-90 rtl:rotate-90": group().collapsed,
              "opacity-0 group-hover/sidebar-group:opacity-100 group-has-[:focus-visible]/sidebar-group:opacity-100 [@media(hover:none)]:opacity-100":
                !group().collapsed,
            }}
          />
        </button>
        <span class="relative flex size-5 shrink-0 items-center justify-center">
          <Show when={group().collapsed && group().open > 0}>
            <span
              class="text-[11px] leading-[var(--line-height-compact)] text-v2-text-text-faint"
              classList={{
                "group-hover/sidebar-group:invisible group-has-[:focus-visible]/sidebar-group:invisible": !!project(),
              }}
            >
              {group().open}
            </span>
          </Show>
          <Show when={project()}>
            <span class="hover-reveal absolute inset-0 flex items-center justify-center group-hover/sidebar-group:opacity-100 focus-within:opacity-100">
              <IconButton
                icon={<Icon name="edit" />}
                variant="ghost-muted"
                size="small"
                aria-label={language.t("command.session.new")}
                onClick={newSession}
              />
            </span>
          </Show>
        </span>
      </div>
    )
  }

  const toggleFilter = (kind: SidebarFilterKind, value: string, on: boolean) =>
    setLocal("filters", kind, (values: string[]) =>
      on ? [...new Set([...values, value])] : values.filter((item) => item !== value),
    )

  // Row status is only worked out when it changes the view, so read the unread state directly.
  const isUnread = (row: Row) =>
    !!row.session && !!ctxOf(row.server)?.notification.session.unread(row.session.id, row.session)

  const readableRows = () => [...rows().filter((row) => pins.shown().has(row.key)), ...visibleRows()]

  const markAllRead = () =>
    readableRows().forEach((row) => {
      if (row.session && isUnread(row)) ctxOf(row.server)?.notification.session.markViewed(row.session.id)
    })

  const anyUnread = () => readableRows().some(isUnread)

  // The pinned rows come first in the number keys, though they sit above this section's header, outside the strip.
  const leading = (): TabStripLeading | undefined =>
    pins.visibleItems().length === 0
      ? undefined
      : {
          content: undefined,
          keys: pins.keys(),
          unread: pins.unread,
          navigate: openPinned,
          onHints: setHints,
        }

  const openPinned = (key: string) => {
    const tab = tabs.visible.find((item) => tabKey(item) === key)

    // As for a tab, this forgets the subagent that was open in it last.
    if (tab) target(tab)
    pins.openKey(key)
  }

  const pinnedTree: PinnedTree = {
    footer: (pin) => treeFooter(sessionRowKey(pin.server, pin.sessionId)),
    menuItems: (pin) => stopBelowItem(sessionRowKey(pin.server, pin.sessionId)),
    highlightActive: () => !viewedRow(),
    open: (pin) => openPinned(pins.keyOf(pin)),
  }

  const tabContextMenu = (tab: Tab) =>
    tab.type === "session" ? <PinToggleItem pin={{ server: tab.server, sessionId: tab.sessionId }} /> : undefined

  const filterCount = () => local.filters.status.length + local.filters.server.length + local.filters.project.length

  return (
    <div ref={element} data-slot="sidebar-customized" class="flex min-h-0 flex-1 flex-col [app-region:no-drag]">
      <Show when={pins.visibleItems().length > 0}>
        {/* Many pins scroll within their own part, so the sessions below always keep room. Subagents take more of it. */}
        <div
          data-slot="sidebar-pinned"
          data-shortcut-hints={hints() ? "" : undefined}
          class="no-scrollbar shrink-0 overflow-x-hidden overflow-y-auto"
          classList={{
            "max-h-[40%]": unfoldedKeys().every((key) => !pinnedKeys().has(key)),
            "max-h-[70%]": unfoldedKeys().some((key) => pinnedKeys().has(key)),
          }}
        >
          <PinnedArea orientation="vertical" quiet tree={pinnedTree} />
        </div>
      </Show>
      <div class="flex h-7 shrink-0 items-center gap-1.5 ps-2 pe-1">
        <span class="min-w-0 flex-1 truncate text-[13px] leading-[var(--line-height-compact)] font-medium text-v2-text-text-muted">
          {language.t("sidebar.view.sessions")}
        </span>
        <SidebarViewMenu
          state={state()}
          servers={serverOptions()}
          projects={projectOptions()}
          canMarkRead={anyUnread()}
          onGrouping={(value) => setView("grouping", value)}
          onOrdering={(value) => setView("ordering", value)}
          onShow={(key, value) => (key === "subagents" ? setView("subagentTree", value) : setView("show", key, value))}
          onFilter={toggleFilter}
          onResetFilters={() => setLocal("filters", { status: [], server: [], project: [] })}
          onMarkRead={markAllRead}
        />
        <IconButton
          icon={<Icon name="plus" />}
          variant="ghost-muted"
          size="small"
          aria-label={language.t("command.session.new")}
          onClick={props.onNewSession}
        />
      </div>
      <div class="flex min-h-0 flex-1 flex-col pt-1">
        {props.children({
          sections: sections(),
          tabFooter,
          tabLabel,
          tabMenu,
          tabContextMenu,
          target,
          highlightActive: () => !viewedRow(),
          leading: leading(),
        })}
        <Show when={filterCount() > 0 && !visibleRows().some((row) => !row.active)}>
          <div class="px-2 py-2 text-12-regular text-v2-text-text-faint">
            {language.t("sidebar.view.noMatch")}{" "}
            <button
              type="button"
              class="underline hover:text-v2-text-text-base"
              onClick={() => setLocal("filters", { status: [], server: [], project: [] })}
            >
              {language.t("sidebar.view.resetFilters")}
            </button>
          </div>
        </Show>
      </div>
    </div>
  )
}

/** Tracks session activity on every server, and keeps a preview tab once its session does something. */
function createSidebarActivityListener() {
  const tabs = useTabs()

  const global = useGlobal()

  // Keep a preview tab once its session shows activity. Ordering comes from the shared data layer, so this listener
  // only decides when a preview has become worth keeping.
  createEffect(() => {
    global.servers.list().forEach((conn) => {
      const server = ServerConnection.key(conn)
      const ctx = global.serverCtx(server)

      if (!ctx) return
      onCleanup(
        ctx.data.listen(({ details }) => {
          if (!isSidebarSessionActivity(details)) return
          const sessionID = details.data.sessionID
          const preview = tabs.preview()

          if (
            preview?.server === server &&
            (preview.sessionId === sessionID || preview.sessionId === ctx.data.session.root(sessionID))
          )
            tabs.keepPreview()
        }),
      )
    })
  })
}
