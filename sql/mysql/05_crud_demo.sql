START TRANSACTION;
INSERT INTO zones(code,name) VALUES ('DEMO_TEMP','临时区');
SET @z=LAST_INSERT_ID();
INSERT INTO devices(zone_id,device_code,device_name,device_type)
VALUES (@z,'DEMO_TEMP','测试仪','环境');
SET @d=LAST_INSERT_ID();
INSERT INTO monitor_tasks(task_code,task_name,device_id,metric,sample_interval_seconds,warning_max,created_by)
VALUES ('DEMO_TEMP','温度复核',@d,'temperature',300,32,1);
SELECT d.device_code,d.device_name,t.warning_max FROM devices d
JOIN monitor_tasks t ON t.device_id=d.id WHERE d.device_code='DEMO_TEMP';
UPDATE devices SET device_name='校准仪' WHERE id=@d;
UPDATE monitor_tasks SET warning_max=35 WHERE device_id=@d;
SELECT d.device_code,d.device_name,t.warning_max FROM devices d
JOIN monitor_tasks t ON t.device_id=d.id WHERE d.device_code='DEMO_TEMP';
DELETE FROM monitor_tasks WHERE device_id=@d;
DELETE FROM devices WHERE id=@d;
DELETE FROM zones WHERE id=@z;
COMMIT;
SELECT (SELECT COUNT(*) FROM zones WHERE code='DEMO_TEMP')+
       (SELECT COUNT(*) FROM devices WHERE device_code='DEMO_TEMP')+
       (SELECT COUNT(*) FROM monitor_tasks WHERE task_code='DEMO_TEMP') AS remaining;
