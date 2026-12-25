-- 单设备序列、最新状态、固定区间和独立聚合
SHOW VERSION;
COUNT TIMESERIES root.campus.**;
SHOW DEVICES root.campus.**;
SELECT LAST temperature,online FROM root.campus.HC_001;
SELECT temperature FROM root.campus.HC_001 WHERE time >= 1797523200000 AND time < 1798128000000 ORDER BY TIME DESC LIMIT 10;
SELECT AVG(temperature) FROM root.campus.HC_001;
SELECT MAX_VALUE(temperature) FROM root.campus.HC_001;
SELECT MIN_VALUE(temperature) FROM root.campus.HC_001;
SELECT COUNT(temperature) FROM root.campus.HC_001;
