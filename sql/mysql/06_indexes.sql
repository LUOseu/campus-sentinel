CREATE INDEX ix_zone_life ON devices(zone_id,lifecycle_status);
CREATE INDEX ix_active_device ON monitor_tasks(is_active,device_id);
CREATE INDEX ix_status_time ON alerts(status,reading_time);
CREATE INDEX ix_timeline ON alert_events(alert_id,occurred_at,id);
CREATE INDEX ix_assignee_queue ON maintenance_orders(assignee_id,status,due_at);
CREATE INDEX ix_device_history ON maintenance_orders(device_id,opened_at);
