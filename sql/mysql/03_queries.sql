-- 默认参数为 NULL，查询全部。例 SET @zone=1, @state='OPEN', @min_minutes=10;
-- Q1
SELECT a.alert_code,z.name AS zone,d.device_code,d.device_name,t.metric,
       a.reading_value,a.severity,a.status,a.reading_time
FROM alerts a JOIN monitor_tasks t ON t.id=a.task_id
JOIN devices d ON d.id=t.device_id JOIN zones z ON z.id=d.zone_id
WHERE a.status IN ('OPEN','ACKNOWLEDGED')
  AND (@zone IS NULL OR z.id=@zone)
  AND (@state IS NULL OR a.status=@state)
ORDER BY (a.severity='CRITICAL') DESC,a.reading_time DESC,a.id;
-- Q2
SELECT z.id AS zone_id,z.name AS zone,COUNT(DISTINCT d.id) AS devices,
       COUNT(a.id) AS alerts,
       SUM(CASE WHEN a.status IN ('OPEN','ACKNOWLEDGED') THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN a.severity='CRITICAL' THEN 1 ELSE 0 END) AS critical
FROM zones z LEFT JOIN devices d ON d.zone_id=z.id
LEFT JOIN monitor_tasks t ON t.device_id=d.id
LEFT JOIN alerts a ON a.task_id=t.id
WHERE (@zone IS NULL OR z.id=@zone)
GROUP BY z.id,z.name ORDER BY pending DESC,z.id;
-- Q3
SELECT d.device_code,d.device_name,z.name AS zone,COUNT(t.id) AS tasks,
       SUM(CASE WHEN t.is_active=1 THEN 1 ELSE 0 END) AS active_tasks,
       COALESCE(GROUP_CONCAT(t.metric ORDER BY t.metric),'未配置') AS metrics,
       MIN(t.sample_interval_seconds) AS min_seconds
FROM devices d JOIN zones z ON z.id=d.zone_id
LEFT JOIN monitor_tasks t ON t.device_id=d.id
WHERE (@zone IS NULL OR z.id=@zone)
GROUP BY d.id,d.device_code,d.device_name,z.name ORDER BY tasks,d.id;
-- Q4
SELECT u.display_name,COUNT(o.id) AS assigned,
       SUM(CASE WHEN o.status='COMPLETED' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN o.status NOT IN ('COMPLETED','CANCELLED')
                AND o.due_at<UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS overdue,
       ROUND(AVG(CASE WHEN o.status='COMPLETED' THEN
             TIMESTAMPDIFF(SECOND,o.opened_at,o.completed_at)/3600 END),2) AS avg_hours
FROM users u LEFT JOIN maintenance_orders o ON o.assignee_id=u.id
WHERE u.role='MAINTAINER' AND (@person IS NULL OR u.id=@person)
GROUP BY u.id,u.display_name ORDER BY assigned DESC,u.id;
-- Q5
SELECT z.name AS zone,COUNT(a.id) AS alerts,
       ROUND(AVG(TIMESTAMPDIFF(SECOND,e.opened,e.acked)/60),2) AS ack_minutes,
       ROUND(AVG(TIMESTAMPDIFF(SECOND,e.opened,e.solved)/60),2) AS solve_minutes,
       COUNT(CASE WHEN e.acked IS NULL AND e.opened<UTC_TIMESTAMP()-INTERVAL 1 HOUR
             THEN 1 END) AS unacked_1h,
       GROUP_CONCAT(CASE WHEN e.acked IS NULL AND e.opened<UTC_TIMESTAMP()-INTERVAL 1 HOUR
             THEN a.alert_code END ORDER BY a.id) AS late_codes
FROM alerts a JOIN monitor_tasks t ON t.id=a.task_id
JOIN devices d ON d.id=t.device_id JOIN zones z ON z.id=d.zone_id
LEFT JOIN (
  SELECT alert_id,
         MIN(CASE WHEN to_status='OPEN' THEN occurred_at END) AS opened,
         MIN(CASE WHEN to_status='ACKNOWLEDGED' THEN occurred_at END) AS acked,
         MIN(CASE WHEN to_status='RESOLVED' THEN occurred_at END) AS solved
  FROM alert_events GROUP BY alert_id
) e ON e.alert_id=a.id
WHERE (@zone IS NULL OR z.id=@zone)
GROUP BY z.id,z.name HAVING @min_minutes IS NULL OR ack_minutes>=@min_minutes
ORDER BY ack_minutes DESC,z.id;
