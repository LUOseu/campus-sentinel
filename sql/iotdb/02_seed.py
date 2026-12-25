"""Standard-library REST v2 importer for a NEW Apache IoTDB tree database."""
import base64, json, os, re, sys, urllib.request
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parents[1]/'scripts'))
from fixture import METRICS, code, samples
for line in Path('.env').read_text(encoding='utf8').splitlines():
    if '=' in line and not line.startswith('#'):
        key,val=line.split('=',1)
        os.environ.setdefault(key,val.strip())
auth=base64.b64encode((os.environ['IOTDB_USER']+':'+os.environ['IOTDB_PASSWORD']).encode()).decode()

def post(action,body):
    request=urllib.request.Request(os.environ['IOTDB_URL']+'/rest/v2/'+action,
        json.dumps(body).encode(),{'Authorization':'Basic '+auth,'Content-Type':'application/json'})
    with urllib.request.urlopen(request,timeout=30) as r:
        data=json.load(r)
    if data.get('code',200)!=200:
        raise RuntimeError(str(data)[:500])
    return data

def statements(name):
    text=re.sub(r'--[^\n]*','',(here/name).read_text(encoding='utf8'))
    return [s.strip() for s in text.split(';') if s.strip()]

def run(stmt):
    return post('query' if stmt.split()[0].upper() in ['SELECT','SHOW','COUNT'] else 'nonQuery',{'sql':stmt})

def main():
    database,model=statements('01_model.sql')
    statuses=run('SHOW CLUSTER')['values'][2]
    if len(statuses)<2 or any(s!='Running' for s in statuses):
        raise SystemExit('IoTDB 节点未就绪，请检查磁盘和节点日志后重试 '+str(statuses))
    if 'root.campus' in (run('SHOW DATABASES')['values'] or [[]])[0]:
        raise SystemExit('root.campus 已存在，拒绝覆盖')
    print(run(database))
    for d in range(1,25):
        device=code(d)
        assert re.fullmatch('[A-Z][A-Z0-9_]*',device)
        print(device,run(model.replace('DEVICE_CODE',device)),flush=True)
        points=list(samples(d))
        for start in range(0,len(points),504):
            times,values=zip(*points[start:start+504])
            post('insertTablet',{'device':'root.campus.'+device,'is_aligned':True,
               'measurements':METRICS+['online'],'data_types':['DOUBLE']*5+['BOOLEAN'],
               'timestamps':times,'values':list(zip(*values))})
    for stmt in statements('03_queries.sql'):
        print(stmt,run(stmt))
if __name__=='__main__': main()
