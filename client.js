window.__ModuleLoader__.load({
  id: 'dsh-session-delete-permanent',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports

    const inject = ['contextMenus']

    function apply(ctx) {
      const menus = ctx.contextMenus
      const disposeMenu = menus.register({
        id: 'session.delete.permanent',
        target: 'session',
        order: 650,
        resolve: (target) => {
          if (!target || typeof target.sessionId !== 'string') return []
          const title = typeof target.displayTitle === 'string' && target.displayTitle.length > 0
            ? target.displayTitle
            : '此会话'
          return [{
            id: 'delete-permanent',
            label: '删除',
            icon: { key: 'workspace.delete' },
            separatorBefore: true,
            danger: true,
            failureLabel: '删除会话失败',
            run: async () => {
              const confirmed = window.confirm(
                '确定要永久删除会话「' + title + '」吗？\n\n此操作不可撤销：会话的全部对话记录和文件都会从本地删除。'
              )
              if (!confirmed) return
              try {
                const response = await fetch(
                  '/api/dsh-session-delete-permanent?sessionId=' + encodeURIComponent(target.sessionId),
                  {
                    method: 'DELETE',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: { accept: 'application/json' },
                  },
                )
                let data = null
                try { data = await response.json() } catch {}
                if (!response.ok || !data || data.ok !== true) {
                  const message = data && typeof data.error === 'string' ? data.error : ('HTTP ' + response.status)
                  throw new Error(message)
                }
                menus.notify(data.removed ? '会话已永久删除' : '会话记录已清理', true)
                try {
                  const sessions = ctx.get('sessions')
                  if (sessions && typeof sessions.refresh === 'function') await sessions.refresh()
                } catch {}
              } catch (error) {
                menus.notify('删除失败：' + (error instanceof Error ? error.message : String(error)), false)
              }
            },
          }]
        },
      })
      ctx.effect(() => disposeMenu, 'dsh-session-delete-permanent: session context menu')
    }

    exports.apply = apply
    exports.inject = inject
    exports.name = 'dsh-session-delete-permanent'
    return module.exports
  },
})
