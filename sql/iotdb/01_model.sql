-- 树模型，设备编码由脚本校验后替换
CREATE DATABASE root.campus;
CREATE ALIGNED TIMESERIES root.campus.DEVICE_CODE(temperature DOUBLE, humidity DOUBLE, pm25 DOUBLE, power_kw DOUBLE, vibration DOUBLE, online BOOLEAN);
