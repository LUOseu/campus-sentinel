# 验收矩阵与业务口径

项目以课程任务书的四项要求为准，选用园区设备监测场景。当前项目从独立空库初始化，不依赖旧系统、外部账号或课堂资料原件。以 SQL 文件作为关系模型唯一来源，使用 Hono、mysql2 和参数化 SQL，减少两套建模定义不一致的风险。

## 可验证的交付范围

|课程项目|应用或交付物|独立验证|
|---|---|---|
|需求与六阶段设计|[报告第 1–5 章](项目设计报告.pdf)、[数据流](diagrams/业务数据流.svg)|核对业务边界、角色矩阵、函数依赖、索引与权限|
|概念与逻辑设计|[完整 E-R 图](diagrams/ER-完整图.svg)、[任务局部图](diagrams/ER-设备任务告警.svg)、[处置局部图](diagrams/ER-告警工单局部图.svg)|七个实体、十个联系逐项检查外键和非空规则|
|设备、任务管理|设备管理、监测任务、区域与账号|[CRUD 回读](../evidence/crud.txt)、[数据库约束](../evidence/constraints.json)|
|采样与判级|时序分析、告警中心|[时序统计](../evidence/iotdb/count-result.txt)、[写入后回读](../evidence/point.json)|
|告警状态与工单|告警中心、维护工单|[跳级拒绝](../evidence/jump.json)、[事务与并发](../evidence/verification.json)|
|业务分析|Q1 到 Q5、复制 SQL 与导出 CSV|[原始 SQL](../sql/mysql/03_queries.sql)、[完整查询结果](../evidence/query-results/)|
|访问控制|四类应用角色和三类关系库账号|[HTTP 验证](../evidence/http.json)、[数据库拒绝记录](../evidence/permissions/)|
|物理优化|两组索引前后计划|[EXPLAIN 记录](../evidence/explain/)|
|系统运行|桌面与 375 px 移动布局|[浏览器记录](../evidence/browser.json)、[截图索引](演示说明.md)|

## 逻辑关系模式

各表的 id 是自增主键。完整类型和约束以 [DDL](../sql/mysql/01_schema.sql) 为准。

- zones(**id**, code, name, location, created_at)
- users(**id**, username, password_hash, display_name, role, is_active, created_at, updated_at)
- devices(**id**, zone_id, device_code, device_name, device_type, model, serial_no, lifecycle_status, installed_at, created_at, updated_at)
- monitor_tasks(**id**, task_code, task_name, device_id, metric, sample_interval_seconds, warning_min, warning_max, critical_min, critical_max, is_active, created_by, created_at, updated_at)
- alerts(**id**, alert_code, task_id, reading_time, reading_value, severity, status, message, created_at, updated_at)
- alert_events(**id**, alert_id, from_status, to_status, actor_user_id, note, occurred_at)
- maintenance_orders(**id**, order_code, device_id, source_alert_id, title, description, priority, status, created_by, assignee_id, opened_at, due_at, completed_at, result_note, updated_at)

## 服务边界

|入口|读取或修改的数据|限制|
|---|---|---|
|GET /api/health、/api/session|版本、当前登录信息|不返回连接串或口令|
|POST /api/login、/api/logout|账号验证、会话|Cookie 有效 8 小时，服务重启后重新登录|
|GET /api/data|基础档案、业务列表、区域统计|维护员只接收自己的工单和关联告警，列表在客户端筛选和分页|
|GET /api/online、POST /api/series|在线状态、最新值、趋势和四个区间聚合|指标白名单、闭区间、1 至 5,000 条明细|
|POST /api/device、/api/task、/api/remove|新增、编辑、删除设备或任务|管理员授权。编码不可改，历史记录受保护|
|POST /api/zone、/api/user|新增、编辑区域与账号|管理员授权，用户停用保留历史|
|POST /api/ingest|写对齐读数，按启用规则判级|值班员或管理员，至少一项数值，online 不独立成样本|
|GET /api/events/:id、POST /api/alert|时间线、确认、解决|处置需值班员或管理员，状态行锁和事件同一事务|
|POST /api/order、/api/move|建单、派单、开始、完成、取消|值班员可建单，管理员可派单、取消，承接人或管理员可开工和完工|
|POST /api/report、GET /api/permissions|固定报表及数据库权限测试记录|不接收外部 SQL，维护员不开放全园报表|

**时序口径**　一个设备一个时间戳算一条对齐记录，同一行可含多个指标。在线率取最后一次显式 online=true 的设备数除以设备总数，缺报显示无读数。温度曲线可展示历史读数，参考线使用当前任务阈值。种子时间以北京时间显示，CSV 导出的 UTC 时间以 Z 结束。

**一致性边界**　MySQL 内的更新与审计写入同一事务。IoTDB 在告警生成前写入，跨库没有原子提交。失败后按原设备、时间和原值重试，不同值返回冲突。设备编码限制为大写字母开头，后接大写字母、数字或下划线。空测点删除与 MySQL 档案删除跨库也有失败窗口，需先核对两库再决定是否重试。没有接入硬件、网络心跳或消息队列。
