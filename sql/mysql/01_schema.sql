-- 仅用于新库。遇到同名数据库时立即停止。
CREATE DATABASE campus CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE campus;
SET time_zone='+00:00';
CREATE TABLE zones (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 code VARCHAR(32) NOT NULL UNIQUE,
 name VARCHAR(64) NOT NULL,
 location VARCHAR(255),
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE users (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 username VARCHAR(64) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL,
 display_name VARCHAR(64) NOT NULL,
 role VARCHAR(20) NOT NULL CHECK(role IN ('ADMIN','OPERATOR','MAINTAINER','VIEWER')),
 is_active BOOLEAN NOT NULL DEFAULT TRUE CHECK(is_active IN (0,1)),
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE devices (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 zone_id BIGINT UNSIGNED NOT NULL,
 device_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 device_name VARCHAR(100) NOT NULL,
 device_type VARCHAR(40) NOT NULL,
 model VARCHAR(80),
 serial_no VARCHAR(80) UNIQUE,
 lifecycle_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK(lifecycle_status IN ('ACTIVE','MAINTENANCE','RETIRED')),
 installed_at DATE,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 FOREIGN KEY(zone_id) REFERENCES zones(id) ON DELETE RESTRICT,
 CHECK(device_code REGEXP '^[A-Z][A-Z0-9_]*$')
) ENGINE=InnoDB;

CREATE TABLE monitor_tasks (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 task_code VARCHAR(64) NOT NULL UNIQUE,
 task_name VARCHAR(100) NOT NULL,
 device_id BIGINT UNSIGNED NOT NULL,
 metric VARCHAR(32) NOT NULL CHECK(metric IN ('temperature','humidity','pm25','power_kw','vibration')),
 sample_interval_seconds INT NOT NULL CHECK(sample_interval_seconds>0),
 warning_min DECIMAL(14,3),
 warning_max DECIMAL(14,3),
 critical_min DECIMAL(14,3),
 critical_max DECIMAL(14,3),
 is_active BOOLEAN NOT NULL DEFAULT TRUE CHECK(is_active IN (0,1)),
 created_by BIGINT UNSIGNED NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE(device_id,metric),
 FOREIGN KEY(device_id) REFERENCES devices(id) ON DELETE RESTRICT,
 FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT,
 CONSTRAINT ck_any_limit CHECK(COALESCE(warning_min,warning_max,critical_min,critical_max) IS NOT NULL),
 CONSTRAINT ck_warn CHECK(warning_min IS NULL OR warning_max IS NULL OR warning_min<=warning_max),
 CONSTRAINT ck_crit CHECK(critical_min IS NULL OR critical_max IS NULL OR critical_min<=critical_max),
 CONSTRAINT ck_low CHECK(critical_min IS NULL OR warning_min IS NULL OR critical_min<=warning_min),
 CONSTRAINT ck_high CHECK(critical_max IS NULL OR warning_max IS NULL OR critical_max>=warning_max),
 CHECK(critical_min IS NULL OR warning_max IS NULL OR critical_min<=warning_max),
 CHECK(warning_min IS NULL OR critical_max IS NULL OR warning_min<=critical_max)
) ENGINE=InnoDB;

CREATE TABLE alerts (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 alert_code VARCHAR(64) NOT NULL UNIQUE,
 task_id BIGINT UNSIGNED NOT NULL,
 reading_time DATETIME(3) NOT NULL,
 reading_value DECIMAL(14,3) NOT NULL,
 severity VARCHAR(16) NOT NULL CHECK(severity IN ('WARNING','CRITICAL')),
 status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
 message VARCHAR(500) NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE(task_id,reading_time),
 FOREIGN KEY(task_id) REFERENCES monitor_tasks(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE alert_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 alert_id BIGINT UNSIGNED NOT NULL,
 from_status VARCHAR(20),
 to_status VARCHAR(20) NOT NULL,
 actor_user_id BIGINT UNSIGNED,
 note VARCHAR(500),
 occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY(alert_id) REFERENCES alerts(id) ON DELETE RESTRICT,
 FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT,
 UNIQUE(alert_id,to_status),
 CONSTRAINT ck_path CHECK(
  (from_status IS NULL AND to_status='OPEN') OR
  (from_status IS NOT NULL AND actor_user_id IS NOT NULL AND
    ((from_status='OPEN' AND to_status='ACKNOWLEDGED') OR
     (from_status='ACKNOWLEDGED' AND to_status='RESOLVED'))))
) ENGINE=InnoDB;

CREATE TABLE maintenance_orders (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 order_code VARCHAR(64) NOT NULL UNIQUE,
 device_id BIGINT UNSIGNED NOT NULL,
 source_alert_id BIGINT UNSIGNED UNIQUE,
 title VARCHAR(120) NOT NULL,
 description TEXT NOT NULL,
 priority VARCHAR(16) NOT NULL CHECK(priority IN ('LOW','MEDIUM','HIGH','URGENT')),
 status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ASSIGNED','IN_PROGRESS','COMPLETED','CANCELLED')),
 created_by BIGINT UNSIGNED NOT NULL,
 assignee_id BIGINT UNSIGNED,
 opened_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 due_at DATETIME(3),
 completed_at DATETIME(3),
 result_note VARCHAR(1000),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 FOREIGN KEY(device_id) REFERENCES devices(id) ON DELETE RESTRICT,
 FOREIGN KEY(source_alert_id) REFERENCES alerts(id) ON DELETE RESTRICT,
 FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT,
 FOREIGN KEY(assignee_id) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(status NOT IN ('ASSIGNED','IN_PROGRESS','COMPLETED') OR assignee_id IS NOT NULL),
 CHECK(status<>'PENDING' OR assignee_id IS NULL),
 CHECK(due_at IS NULL OR due_at>=opened_at),
 CHECK((status='COMPLETED' AND completed_at IS NOT NULL AND completed_at>=opened_at
        AND result_note IS NOT NULL AND CHAR_LENGTH(TRIM(result_note))>0)
       OR (status<>'COMPLETED' AND completed_at IS NULL))
) ENGINE=InnoDB;
