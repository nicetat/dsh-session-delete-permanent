# dsh-session-delete-permanent

为 DeepSeek Harness 的会话右键菜单增加「删除」项；确认后永久删除该会话的本地记录和文件。

## 功能

- 在侧边栏任意会话的右键菜单末尾增加红色「删除」操作。
- 点击后弹出确认框；确认后从本地会话存储中删除该会话目录（`~/.dsh/sessions/*/<sessionId>`），并从工作区、置顶、归档状态中移除，触发会话列表刷新。
- 会话仍在运行（运行中/忙碌）时返回 HTTP 409，不会中断正在进行的任务。
- 删除是永久性的，不经过回收站，不可撤销。

## 兼容性

在 DeepSeek Harness Desktop `0.2.2-rc.1`（Windows，profile `desktop`）上验证。

## 安装

### 方式一：插件市场（dshmarket）

收录后，在 DSH 的「插件市场」中搜索 `dsh-session-delete-permanent` 或「永久删除会话」，点击安装即可。

本仓库的收录条目见 [market/awesome-entry.yml](market/awesome-entry.yml)；当前尚未提交收录，提交方式见下文「发布与收录」。

### 方式二：官方 Plugins → Add plugin（无需 bat，也无需等到收录）

仓库公开（或 npm 发布）后，在任意电脑的 DSH「Plugins」页点 **Add plugin**，粘贴以下任一内容并确认安装，完成后点 **Enable now**：

- Git 地址：`https://github.com/nicetat/dsh-session-delete-permanent`
- npm 包名：`dsh-session-delete-permanent@1.0.0`（需先 `npm publish`）
- Release 中的 `.tgz` 地址（如上传了 `npm pack` 产物）

### 方式三：官方 Plugins → Discover（索引源）

官方 Discover 不配置默认索引。把本仓库 `market/index.json` 的 raw 地址添加为索引源后即可搜索安装：

`https://raw.githubusercontent.com/nicetat/dsh-session-delete-permanent/main/market/index.json`

（需要先完成下文第 1、3 步，使该 URL 可访问且其中 `source` 指向已发布版本。）

### 方式四：命令行

```sh
dsh plugin --profile desktop add dsh-session-delete-permanent@1.0.0
```

如果尚未发布到 npm，也可以直接用 Git 仓库源：

```sh
dsh plugin --profile desktop add https://github.com/nicetat/dsh-session-delete-permanent
```

## 使用

右键任意会话 → 「删除」 → 在确认框中点击「确定」。成功后会话会从列表中消失，其本地数据已删除。

## 发布与收录（维护者）

本目录已按插件市场要求准备好，发布前把 `nicetat` 替换成你的 GitHub 用户名：

1. 在 GitHub 新建公开仓库 `dsh-session-delete-permanent`，把本目录内容推送上去；给仓库加上 `dsh-plugin` topic。
2. 修改 `package.json` 的 `repository.url`，以及 `market/awesome-entry.yml` 中的仓库地址。
3. 发布到 npm：`npm login` 后在本目录执行 `npm publish`（包名 `dsh-session-delete-permanent` 当前未被占用）。如果不发布 npm，把 `market/index.json` 的 `source` 改成 Git 源：
   `{ "type": "git", "url": "https://github.com/nicetat/dsh-session-delete-permanent", "commit": "<40 位提交 SHA>" }`，并把 `publishTimestamp` 改成实际发布时间。
4. 向社区插件列表提交收录：复制 `market/awesome-entry.yml` 为 awesome-dsh-plugin 仓库的 `data/plugins/nicetat__dsh-session-delete-permanent.yml`，提 PR。该列表要求仓库创建满 1 天，合并后 dshmarket 插件市场即可搜索并一键安装。
5. 只使用官方 Discover 时，可以不提交 PR，直接把第 1、3 步完成后的 `market/index.json` raw 地址添加为索引源。

## 实现说明

- 宿主端（`index.js`）注册 `DELETE /api/dsh-session-delete-permanent?sessionId=...`，要求 owner 身份；运行中会话拒绝删除；通过 `agents.create/resume` 钩子捕获会话释放函数，删除前释放活动会话，再清理工作区状态与会话目录，最后广播 `api-session/removed`。
- 客户端（`client.js`）通过 `contextMenus.register` 注册会话菜单项。
- 无第三方依赖。

## License

MIT
