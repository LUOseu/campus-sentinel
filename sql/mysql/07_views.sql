CREATE SQL SECURITY DEFINER VIEW v_alert_worklist AS
SELECT a.alert_code,z.name AS zone,d.device_code,d.device_name,t.metric,
       a.reading_value,a.severity,a.status,a.reading_time
FROM alerts a JOIN monitor_tasks t ON t.id=a.task_id
JOIN devices d ON d.id=t.device_id JOIN zones z ON z.id=d.zone_id
WHERE a.status IN ('OPEN','ACKNOWLEDGED')
ORDER BY (a.severity='CRITICAL') DESC,a.reading_time DESC,a.id;

CREATE SQL SECURITY DEFINER VIEW v_zone_alert_summary AS
SELECT z.id AS zone_id,z.name AS zone,COUNT(DISTINCT d.id) AS devices,
       COUNT(a.id) AS alerts,
       SUM(CASE WHEN a.status IN ('OPEN','ACKNOWLEDGED') THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN a.severity='CRITICAL' THEN 1 ELSE 0 END) AS critical
FROM zones z LEFT JOIN devices d ON d.zone_id=z.id
LEFT JOIN monitor_tasks t ON t.device_id=d.id
LEFT JOIN alerts a ON a.task_id=t.id
GROUP BY z.id,z.name ORDER BY pending DESC,z.id;

CREATE SQL SECURITY DEFINER VIEW v_device_monitoring_coverage AS
SELECT d.device_code,d.device_name,z.name AS zone,COUNT(t.id) AS tasks,
       SUM(CASE WHEN t.is_active=1 THEN 1 ELSE 0 END) AS active_tasks,
       COALESCE(GROUP_CONCAT(t.metric ORDER BY t.metric),'未配置') AS metrics,
       MIN(t.sample_interval_seconds) AS min_seconds
FROM devices d JOIN zones z ON z.id=d.zone_id
LEFT JOIN monitor_tasks t ON t.device_id=d.id
GROUP BY d.id,d.device_code,d.device_name,z.name ORDER BY tasks,d.id;

