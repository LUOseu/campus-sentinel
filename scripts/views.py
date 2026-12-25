"""Generate default Q1–Q3 as read-only views with no session parameters."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]/'sql/mysql'
queries=re.split(r'-- Q\d\n',(root/'03_queries.sql').read_text(encoding='utf8'))[1:]
with (root/'07_views.sql').open('w',encoding='utf8') as f:
    for name,q in zip(['alert_worklist','zone_alert_summary','device_monitoring_coverage'],queries):
        f.write('CREATE SQL SECURITY DEFINER VIEW v_'+name+' AS\n')
        f.write(''.join(line for line in q.splitlines(True) if '@' not in line)+'\n')
