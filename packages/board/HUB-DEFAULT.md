当前个人版看板默认使用 hub，与中枢共用 hub.sqlite 保存任务。

- 正常启动无需环境变量，无需手动切换数据源。
- 中枢不可用时保持 hub，只读等待恢复，不自动切回 board.json。
- 旧 board.json 保留为备份；只有显式指定 DSH_TASKBOARD_SOURCE=legacy 或页面参数 boardSource=legacy 才进入恢复模式。
- `node dsh-super-hub/scripts/unify-hub.mjs` 只读核对旧卡；加 `--apply` 后先做 SQLite 一致性备份和旧看板备份，再补导入缺失卡，保留中枢已有卡及需求。重复执行不重复建卡。
- 修改宿主代码后需要完整退出并重新启动 DSH，页面刷新不会重载宿主模块。
