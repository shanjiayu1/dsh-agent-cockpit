# dsh-obsidian-panel

把本地 Obsidian 笔记库做进 DeepSeek Harness：左侧栏一个入口，点开是整页面板——左边目录树，
中间 Markdown 正文，右边大纲 / 反向链接 / 标签。

## v0.3 功能

- 官方 Obsidian 图标（`/obsidian/logo.svg`）
- 目录树 + 最近打开 + 收藏，拖拽移动笔记
- 右键菜单：打开 / 收藏 / 新建笔记 / 新建文件夹 / 重命名 / 删除 / 在 Obsidian 打开 / 复制路径
- 全文搜索（标题 / 正文 / #标签）
- `[[双链]]` 原地跳转、反向链接
- 关系网络图：按双链关系做力导向布局，点节点打开笔记
- 面板内编辑：编辑 / 预览切换、Ctrl+S 保存、未保存提示
- 新建/重命名/删除走应用内对话框（不依赖浏览器 prompt）
- 设置页里配置 vault 路径（可自动检测）

## 安装

```powershell
# 1. 复制到 profile
Copy-Item "$HOME\.dsh\plugins\dsh-obsidian-panel" "$HOME\.dsh\profiles\desktop\node_modules\dsh-obsidian-panel" -Recurse

# 2. 在 $HOME\.dsh\profiles\desktop\package.json 的 dsh.profile.bundles 里加入 "dsh-obsidian-panel"

# 3. 完全退出 DSH 后重新打开（宿主半需要重启）
```

## 接口

Host 半暴露的路由：

- `POST /obsidian/api` — `{ action, params }`
  - 读：`meta` `tree` `note` `resolve` `search` `tags` `graph` `config/get` `config/detect`
  - 写：`save` `create` `createFolder` `rename` `trash` `move` `open` `config/set` `reindex`
- `GET /obsidian/file?path=<相对路径>` — 附件/图片
- `GET /obsidian/logo.svg` — 官方图标资源

## 说明

- 数据只在本地 vault 内读写，不上传、不联网。
- 删除走 `.trash`，可手动还原。
- vault 路径保存在 `$DSH_HOME/obsidian-panel/config.json`。