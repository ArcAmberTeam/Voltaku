# Voltaku 测试环境

测试站使用 Debian 13、Node.js 24 和 PostgreSQL。宝塔管理数据库和站点反向代理，后端监听 `127.0.0.1:4567`。应用和发布服务以 `voltaku` 运行。

首次部署通过宝塔上传源码、创建数据库和反向代理。将已验证版本放在 `/srv/voltaku/releases/<提交号>/`，用 `/srv/voltaku/current` 指向该目录。数据库连接配置保存在 `/srv/voltaku/shared/config.json`，业务数据和论坛上传文件分别位于同级的 `runtime/` 和 `uploads/`。每个版本通过符号链接使用这些持久文件。完成首次启动、首页和资源插件检查后启用发布定时器。

后续合并到 `develop` 会运行 GitHub Actions 工作流 `Validate staging release`。虚拟机上的定时器每两分钟检查分支，只安装该提交验证成功的版本。新版本构建后再切换目录、重启并检查插件健康接口。启动失败会切回上一版本。数据库结构变更需要在宝塔备份后单独执行迁移。

部署脚本安装在 `/usr/local/lib/voltaku/deploy.sh`，三个 systemd 单元安装在 `/etc/systemd/system/`。发布账号只需要对 `/usr/bin/systemctl restart voltaku-staging.service` 的 sudo 授权。更新这些运维文件后由管理员重新安装并执行 `systemctl daemon-reload`。

`journalctl -u voltaku-deploy.service` 可查虚拟机实际部署结果，`readlink -f /srv/voltaku/current` 可查当前版本。进行宝塔手动维护前执行 `systemctl stop voltaku-deploy.timer`，确认正在运行的发布任务完成。维护结束后执行 `systemctl start voltaku-deploy.timer`。
