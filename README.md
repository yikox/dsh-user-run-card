# DeepSeek Harness 卡片

`dsh-user-run-card` 提供 Bash 运行请求卡和只读代码对比卡。在「协作编辑（只改不测）」中，Agent 可直接做简单的工作区查询；建环境、装依赖、编译和测试仍由用户审阅后点击运行。

## 安装

在 Harness 0.2.2-rc.5 的「插件 → 添加插件」输入 `dsh-user-run-card` 并启用。在会话预设的 `skill-filesystem.config.customSkillDirs` 加入插件包内的 `skills` 目录，再用该预设开启会话。已配置过运行卡的原预设不用重配。

运行请求卡可在 `collaborative-editor`（协作编辑）和 `orchestration`（编排模式）的主会话执行。编排模式须先退出 `/plan`，并由用户点击「运行」；子 Agent 不能出卡或运行。需要支持 Bash 终端的 POSIX 环境及可写会话，默认执行器还需要本机 Bash 沙箱。

## 查看代码对比

对 Agent 说「用对比卡展示这次改动前后的代码」，然后点回答下方的「查看对比」。左侧切换文件，中间并排显示修改前后、有独立行号且同步滚动，右侧显示 Agent 写的变更备注。绿色（+）是新增，红色（−）是删除。

对比卡只展示会话里提供的代码快照，不会执行命令或应用改动。已有待处理的操作卡时，先处理它，再请求对比。Agent 出卡参数见 [对比卡技能](skills/code-compare-card/SKILL.md)。

## 使用运行请求卡

- **直接查询**：Agent 可用 `bash_query` 查询当前目录（`pwd`）、列目录（`ls`／`ls -a`）或读取小型 UTF-8 文本（`cat <文件>`）。只读取工作区，不启动 Bash，不支持管道、重定向或变量展开。复杂文件查询仍用 `read`、`grep`、`glob`。
- **运行或停止**：待运行时默认展开命令。核对脚本和目录后点 ▶，在卡片内打开终端。运行中可点击终端输入，或点 ■ 停止；命令退出后终端只读，不会留下 Bash 提示符。收起卡片不会中断运行。
- **选择执行器**：卡片默认选「Bash（沙箱）」，只按工作区沙箱运行。可在运行或重跑前改选「Bash」，需要会话已开启「完全权限」，不会自动提权。可让 AI 发修订卡来改推荐执行器。
- **结果回传**：命令退出后，无论成功或失败，都自动将退出码和保留的终端输出发回原会话。点击停止不会自动发送。终端合并标准输出和错误输出，也可能保留输入回显；不要输入密码或密钥。需要手动带回输出时，点「将终端输出填入输入框」，它只追加到草稿，不会发送。
- **会话状态**：侧栏蓝点表示运行中或正在停止，绿点表示已结束（不代表成功）。
- **整理卡片**：AI 处理完运行结果后，会主动移除已结束且确定不再需要的卡片，保留可能重跑或仍需排错的卡片。你也可以指定要移除哪张。移除只影响列表，保留会话记录；运行中或正在停止的卡片不会被移除。
- **继续排错**：原命令没变，可以点「重跑」。要改命令，请 Agent 准备关联原卡的修订，核对新命令后再点 ▶。脚本文件变动后，旧卡不会执行。旧的持续 Bash 卡仅供查看，需要运行时请 Agent 重新出卡。

## 发布（维护者）

直接推送 `main`。GitHub 的 [Publish npm package](https://github.com/yikox/dsh-user-run-card/actions/workflows/publish.yml) 会跑测试和打包检查，发布下一个补丁版本到 npm 的 `latest`，再核对公开下载。不用开 PR，也不生成本地安装包或回写版本提交。较旧的运行和已发布的提交会跳过。

首次使用，在 [npm 包设置](https://www.npmjs.com/package/dsh-user-run-card/access) 中添加 [GitHub Actions 可信发布者](https://docs.npmjs.com/trusted-publishers/#configuring-trusted-publishing)：用户 `yikox`，仓库 `dsh-user-run-card`，工作流 `publish.yml`，不填环境，并允许直接 `npm publish`。绑定后可在 Actions 手动运行一次验证，也可等下一次推送。

本地只检查用 `npm run release -- --dry-run`。如果上传已成功但下载尚未确认，用 `npm run release -- --verify <版本号>` 续查，不要手动重新发布。
