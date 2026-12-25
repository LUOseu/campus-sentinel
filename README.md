# 衡测　园区设备运行与环境智能监测系统

从一条传感器读数追溯到告警、处理人和维护结果。MySQL 管理七张业务表，Apache IoTDB 管理六项对齐测点。两库以设备编码关联，提供真实写入、区间统计和审计历史。

[设计报告 PDF](docs/项目设计报告.pdf)　[可编辑 Word](docs/项目设计报告.docx)　[完整 E-R 图](docs/diagrams/ER-完整图.svg)　[课堂演示](docs/演示说明.md)　[验收矩阵](docs/requirements.md)

![运行总览](screenshots/01-overview.png)

## 本地快速启动

在 macOS 或 Linux 使用普通用户。预先安装 Node.js 22、npm、Python 3.9+、curl、JDK、MySQL 8.4 服务端和客户端。实测组合为 macOS ARM64、Node.js 22.21.1、JDK 25、MySQL 8.4.13 和 Apache IoTDB 2.0.12。MySQL 命令需在 PATH 或 Homebrew 的 mysql@8.4 目录中，无需事先启动系统 MySQL 服务。建议使用不含空格的短路径。

在项目根目录执行

```bash
npm run demo
```

首次启动自动安装 npm 依赖、下载并校验 Apache IoTDB、初始化隔离的 MySQL 和时序库，然后构建前端并启动网页。首次下载约 123 MB，耗时取决于网络。已有官方压缩包时可以设置 `IOTDB_ZIP=/绝对路径/apache-iotdb-2.0.12-all-bin.zip` 再运行。示例脚本使用临时 MySQL 端口 13316 和 IoTDB 默认内部端口，独立数据保存在当前目录的 `.runtime/`。该目录含随机数据库密码，请勿分享。

看到“衡测已启动”后访问 [本机监测台](http://127.0.0.1:3100)。检查 [双库健康状态](http://127.0.0.1:3100/api/health)。用 Ctrl+C 退出，等待服务释放端口。再次运行会保留演示数据。若一定要恢复种子，先停止服务，将整个 `.runtime` 目录移到项目外备份，再运行启动命令。端口冲突时脚本会中止，不会接管已有数据库。

|网页账号|角色|适合的操作|
|---|---|---|
|admin|管理员|演示所有业务，管理账号、区域、设备、规则和派单|
|operator、night|值班员|上报、确认、解决、创建工单|
|tech、tech2、tech3、tech4|维护员|查看本人承接的工单，开工和填写结果|
|viewer|访客|查看运行数据、趋势与固定报表|

本地课程账号的初始密码均为 `CampusDemo!26`。网页账号和数据库账号分开管理。仅限可信本机演示，不要把使用示例密码的服务开放到外网。Web 监听回环地址，IoTDB 的 REST 服务可能监听所有网卡，请在隔离网络使用或限制 18080 端口的入站访问。

## 数据规模与验证

固定样本覆盖北京时间 2026 年 12 月 18 日至 24 日。脚本生成的数据用于课程演示，未接入真实硬件。

|数据|初始化结果|证据|
|---|---|---|
|MySQL|6 区域、8 用户、24 设备、36 任务、120 告警、311 事件、30 工单|[七表与分布](evidence/counts.txt)|
|IoTDB|24 台设备各 2,016 个时刻，共 48,384 条对齐记录、144 个测点|[各设备计数](evidence/iotdb/count-result.txt)|
|业务报表|Q1 到 Q5 分别返回 31、6、24、4、5 行|[查询 SQL](sql/mysql/03_queries.sql) 和 [CSV](evidence/query-results/)|
|主库验证|跨库 120 条告警逐点比对、事务回滚、并发确认、部分失败、重试幂等、历史保护|[主验证记录](evidence/verification.json)|
|数据库权限|admin、app、viewer 独立连接，验证读写和拒绝|[授权结果](evidence/permissions/) 和 [约束错误码](evidence/constraints.json)|
|兼容验证|MariaDB 11.4.14 执行相同关系脚本，验证计数、授权、约束和报表|[兼容结果](evidence/mariadb/verification.json)|
|浏览器|桌面与 375 px 视口，含完整工单流程与 CSV 下载|[浏览器记录](evidence/browser.json) 和 [接口授权](evidence/http.json)|

演示服务启动后，在同一目录另开一个终端。下面的集成验证以**尚未手工修改的独立课程库**为前提，浏览器测试放在最后。重新运行会更新当前副本的测试输出，建议用解压后的新副本复现。

```bash
npm run check
npm test
npm run verify:demo
npm run test:http
npm run browser
```

- verify:demo 会临时创建触发器以验证部分失败，执行后清理测试数据。它只连接本目录独立演示库。浏览器测试需要本机 Chrome，macOS 自动查找常规路径，其他系统可设置 CHROME_PATH 或执行 `npm exec -- playwright install chromium`。
- browser 会写入新增设备 HC_LAB07 及关联数据，并覆盖对应截图。再次操作请使用新设备编码，例如 `DEMO_CODE=HC_LAB08 npm run browser`。报告里的数据库计数属于新增前，拒绝历史删除和非法阈值为预期的负向测试。
- 所有脚本在项目根目录运行。前端生产构建为 `npm run build`，包含 TypeScript 检查。npm run demo 已执行该步骤。

## 手工部署

适合已有独立测试实例的情况。手工模式和快速启动模式选择一种即可。不要在同一实例重复执行初始化。

1. 启动空白 MySQL 8.4 实例，确保本机的初始化管理员可以创建 campus、表、视图及三个本地用户。关系型数据库仅使用 MySQL 协议。若使用 MariaDB，需启用 CHECK 和 InnoDB，准备可通过 TCP 登录的初始化账号。MySQL 连接仅在 127.0.0.1 演示模式允许首次取回公钥。
2. 解压 [Apache IoTDB 2.0.12 二进制包](https://archive.apache.org/dist/iotdb/2.0.12/apache-iotdb-2.0.12-all-bin.zip)，设置 JAVA_HOME。在 conf/iotdb-system.properties 中设置 `enable_rest_service=true` 和 `rest_service_port=18080`。在其安装目录执行 `bash sbin/start-standalone.sh`，或先后运行 `bash sbin/start-confignode.sh` 和 `bash sbin/start-datanode.sh`。检查 SHOW CLUSTER 中两个节点都为 Running。停止时使用对应的 sbin/stop-standalone.sh。
3. 回到项目根目录，执行 `npm ci` 和 `cp .env.example .env`，用本地配置替换连接参数。示例文件采用每行一个 KEY=value 的简单格式，不加引号或行内注释。MYSQL_HOST、MYSQL_PORT、MYSQL_ROOT_PASSWORD 指定初始实例。MYSQL_APP_PASSWORD、MYSQL_ADMIN_PASSWORD、MYSQL_VIEWER_PASSWORD 在建账号前替换 SQL 中的示例值，使用 10 至 64 位字母数字或脚本允许的符号。IOTDB_URL、IOTDB_USER、IOTDB_PASSWORD 指向启用 REST 的实例。PORT 默认为 3100。
4. 执行下列命令。开发调试时用 `npm run dev` 替代最后两步，打开 Vite 输出的地址，/api 代理至 3100。自定义后端端口时同步调整 vite.config.ts。

```bash
npm run init
npm run build
npm start
```

初始化程序依次执行 01_schema、02_seed、06_indexes、07_views、04_access_control 和 05_crud_demo，然后由 sql/iotdb/02_seed.py 读取 01_model.sql、批量导入并执行 03_queries.sql。只需单独重跑时序步骤时，用 `python3 sql/iotdb/02_seed.py` 连接**空白时序路径**。MySQL 的 03_queries.sql 为独立只读查询。项目直接调用原始 SQL，无需再执行 ORM 迁移。

手工环境中需要记录索引计划时，可在首次初始化前设置 `RECORD_INIT=1`。专用新库可执行 `VERIFY_FRESH=yes npm run verify`，仅验证 MariaDB 关系部分可执行 `MYSQL_ONLY=1 VERIFY_FRESH=yes npm run verify`。不要对有业务数据的实例执行这些命令。

## 项目结构与运行约定

- [src](src/) 是 React、TypeScript、Recharts 前端。[api](api/) 是 Hono 服务、MySQL 事务和 IoTDB REST v2 访问层。[contracts](contracts/) 提供阈值、输入与状态校验。
- [sql/mysql](sql/mysql/) 含七份 SQL。[sql/iotdb](sql/iotdb/) 含模型、导入器及查询。脚本 `python3 scripts/fixture.py` 可重新生成关系种子，`python3 scripts/views.py` 从 Q1–Q3 生成视图。已提交生成结果，日常启动无需重建。
- [docs](docs/) 含两种报告格式及可编辑图，[screenshots](screenshots/) 为演示图片，[evidence](evidence/) 为测试快照。受限接口和设计取舍见[业务口径](docs/requirements.md)。
- 设备编码不可变。严重阈值优先，触及阈值即告警。时序写入后关系事务失败，须保留原时间、设备和值再重试。不同值覆盖请求被拒绝。MySQL 状态和事件同事务提交，跨库没有原子提交。在线状态取最后一次显式上报，不代表实时心跳。
- 这里的“智能监测”指基于配置规则自动判级和生成可追溯告警。采样周期是设备配置，演示数据通过脚本和页面写入。

## 故障排查

|现象|排查方法|
|---|---|
|无法启动或端口冲突|核对 JAVA_HOME、mysql、mysqld、npm 和本地 13316、18080、3100、10710、10730、6667 端口。先停止自己启动的旧演示|
|IoTDB 只读|查看 .runtime/cn.log、dn.log 和磁盘余量。演示模式在余量不足 8 GiB 或 3% 时退出，在低余量环境只对隔离实例调整预警阈值。手工部署优先释放空间|
|REST 查询无结果|SHOW、COUNT、SELECT 走 query，建模走 nonQuery，写入走 insertTablet。检查 HTTP 状态和响应 code，还要核对区间与时区|
|账号或库已存在|初始化拒绝覆盖。区分临时实例与手工连接配置，保留原库，在新实例复现|
|网页显示 403、409|先核对当前角色、承接人、告警前态和历史引用。数据库权限拒绝见 evidence/permissions/|

## 课程提交

报告封面和第 33 页预留小组信息。按实际贡献确认分工，编辑 Word 并同步导出 PDF。运行 `python3 scripts/package.py 学号-姓名`，将参数替换为提交人的真实信息，生成的 ZIP 在项目上一级目录。脚本只打包 scripts/files.txt 列出的交付文件，跳过本地凭据、数据库、依赖、构建目录和缓存，拒绝覆盖已有同名 ZIP。
