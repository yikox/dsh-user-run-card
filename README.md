# 运行请求卡

DeepSeek Harness「协作编辑（只改不测）」的 Bash 运行卡。Agent 准备命令，用户在原会话审阅并点击运行。不开放模型的终端工具。

## 安装

在 Harness 的「插件 → 添加插件」输入 `dsh-user-run-card` 并启用。需要 Harness 0.2.2-rc.5、本机 Bash 沙箱与「工作区内修改」权限。在 `collaborative-editor` 预设的 `skill-filesystem.config.customSkillDirs` 加入插件包内的 `skills` 目录，再用该预设开启会话。已配置过运行卡的原预设不用重配。

## 使用

- **运行或停止**：展开核对完整命令和工作目录，再点 ▶。默认不限时；运行中可点 ■ 停止。输出实时显示；使用终端控制码的进度条原地更新，普通日志照常换行。退出状态留在卡片上。
- **交互命令**：请 Agent 准备交互运行卡。点 ▶ 后，在卡片内输入，可用方向键、回车和 `Ctrl+C`。它只启动审核过的命令，收起不停止，退出后保留只读结果。某些需要重新打开 `/dev/tty` 的程序可能受沙箱限制。
- **带回输出**：点输出框右上角的箭头，把那一块文本追加到当前会话草稿，不加说明、不覆盖，也不发送。交互终端合并两路输出，键盘输入不会自动发给 AI；会回显的敏感内容不要输入。
- **自动回传**：展开卡片，在运行前勾选「本次运行结束后自动发送结果给 AI」。默认不勾选，重跑时需重新勾选。已勾选的运行结束后，退出状态和卡片保留的输出会发送到原会话，不改动草稿；点击停止不会自动发送。
- **会话状态**：侧栏蓝点表示运行中或正在停止，绿点表示已结束（不代表成功）。
- **整理卡片**：AI 处理完运行结果后，会主动移除已结束且确定不再需要的卡片，保留可能重跑或仍需排错的卡片。你也可以指定要移除哪张。移除只影响列表，保留会话记录；运行中或正在停止的卡片不会被移除。
- **继续排错**：原命令没变，可以点「重跑」。要改命令，把输出带回输入框，请 Agent 准备关联原卡的修订。修订卡会展示新的完整命令，仍需你点 ▶。脚本文件变动后，旧卡不会执行。

## 发布（维护者）

直接推送 `main`。GitHub 的 [Publish npm package](https://github.com/yikox/dsh-user-run-card/actions/workflows/publish.yml) 会跑测试和打包检查，发布下一个补丁版本到 npm 的 `latest`，再核对公开下载。不用开 PR，也不生成本地安装包或回写版本提交。较旧的运行和已发布的提交会跳过。

首次使用，在 [npm 包设置](https://www.npmjs.com/package/dsh-user-run-card/access) 中添加 [GitHub Actions 可信发布者](https://docs.npmjs.com/trusted-publishers/#configuring-trusted-publishing)：用户 `yikox`，仓库 `dsh-user-run-card`，工作流 `publish.yml`，不填环境，并允许直接 `npm publish`。绑定后可在 Actions 手动运行一次验证，也可等下一次推送。

本地只检查用 `npm run release -- --dry-run`。如果上传已成功但下载尚未确认，用 `npm run release -- --verify <版本号>` 续查，不要手动重新发布。
