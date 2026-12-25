"""Start an isolated native course demo on macOS/Linux. Never reuse system databases."""
import base64, hashlib, json, os, secrets, shutil, signal, socket, subprocess
import sys, time, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
R = ROOT / '.runtime'
R.mkdir(mode=0o700,exist_ok=True)
VERSION='2.0.12'
NAME='apache-iotdb-'+VERSION+'-all-bin'
SHA='a6c5dd40a7220840f73176ef7fbcd2c4757be552a8604837f28a7e89ed3192d1d4bd2038d86904ed7edfb5a620b1b9863c6eed5619851486f5aac4c6bdfbe0d4'
iot=R/NAME
db=R/'mysql'
envfile=R/'private.json'
proc=[]
env=dict(os.environ)
env.update(MYSQL_HOST='127.0.0.1',MYSQL_PORT='13316',IOTDB_URL='http://127.0.0.1:18080',IOTDB_USER='root',PORT='3100')
env['PATH']=env['PATH']+':/opt/homebrew/opt/mysql@8.4/bin:/usr/local/opt/mysql@8.4/bin'
if sys.platform=='darwin' and not env.get('JAVA_HOME'):
    env['JAVA_HOME']=subprocess.check_output(['/usr/libexec/java_home'],text=True).strip()
def run(cmd,**kwargs):
    return subprocess.run(cmd,check=True,env=env,**kwargs)
def start(cmd,log,**kw):
    with (R/log).open('ab') as out:
        p=subprocess.Popen(cmd,stdout=out,stderr=out,start_new_session=True,env={**env,**kw})
        proc.append(p)
        return p
def wait_for(fn,name):
    for _ in range(120):
        if any(p.poll() is not None for p in proc): break
        try:
            if fn():return
        except (OSError,ValueError,KeyError):pass
        time.sleep(1)
    raise SystemExit(name+' 未就绪，请查看 .runtime 下相应日志。')
def port_open(port):
    with socket.socket() as s:
        s.settimeout(.5)
        return s.connect_ex(('127.0.0.1',port))==0
def iot_sql(sql,password,method='query'):
    auth=base64.b64encode(('root:'+password).encode()).decode()
    req=urllib.request.Request(env['IOTDB_URL']+'/rest/v2/'+method,json.dumps({'sql':sql}).encode(),
        {'Authorization':'Basic '+auth,'Content-Type':'application/json'})
    with urllib.request.urlopen(req,timeout=4) as response:
        return json.load(response)
def download():
    if iot.exists():return
    file=Path(os.environ.get('IOTDB_ZIP',R/(NAME+'.zip')))
    if not file.exists():
        print('正在下载 Apache IoTDB 2.0.12…',flush=True)
        for domain in ['downloads.apache.org','archive.apache.org/dist']:
            if not subprocess.call(['curl','-fSL','--retry','2','https://'+domain+'/iotdb/'+VERSION+'/'+NAME+'.zip','-o',str(file)]):break
    if hashlib.sha512(file.read_bytes()).hexdigest()!=SHA:raise SystemExit('IoTDB 压缩包校验失败，请移走下载不完整的文件后重试。')
    with zipfile.ZipFile(file) as z:z.extractall(R)
    for f in (iot/'sbin').glob('*.sh'):f.chmod(0o755)
    with (iot/'conf/iotdb-system.properties').open('a') as f:
        f.write('\nenable_rest_service=true\nrest_service_port=18080\n')
        # Only the sandbox instance. Stop below 8 GiB or 3% free space.
        if shutil.disk_usage(R).free/shutil.disk_usage(R).total<.055:
            f.write('disk_space_warning_threshold=0.03\n')
def main():
    if os.name!='posix' or os.getuid()==0:raise SystemExit('请使用 macOS 或 Linux 普通用户启动。')
    for exe in ['java','npm','node','mysqld','mysql','curl','bash']:
        if not shutil.which(exe,path=env['PATH']):raise SystemExit('找不到 '+exe+'，请按 README 安装依赖。')
    for port in [13316,18080,3100,10710,10730,6667]:
        if port_open(port):raise SystemExit('端口 '+str(port)+' 已被占用，未连接或修改已有实例。')
    disk=shutil.disk_usage(R)
    if disk.free<max(8*1024**3,.03*disk.total):raise SystemExit('磁盘余量不足，请先释放空间。')
    if not (ROOT/'node_modules/.bin/tsx').exists():run(['npm','ci'])
    if not (ROOT/'.env').exists():shutil.copyfile(ROOT/'.env.example',ROOT/'.env')
    download()
    if not envfile.exists():
        if db.exists() or (iot/'data').exists():raise SystemExit('找不到演示密钥，拒绝覆盖数据。')
        keys={k:'Temp!7'+secrets.token_hex(10) for k in ['MYSQL_ROOT_PASSWORD','MYSQL_ADMIN_PASSWORD','MYSQL_APP_PASSWORD','MYSQL_VIEWER_PASSWORD','IOTDB_PASSWORD']}
        envfile.write_text(json.dumps(keys))
        envfile.chmod(0o600)
    env.update(json.loads(envfile.read_text()))
    mysql=shutil.which('mysqld',path=env['PATH'])
    # Some Homebrew 8.4 bottles expect a previous protobuf 37 patch release.
    # Limit the compatibility link to this child process and the sandbox.
    libs={}
    if sys.platform=='darwin':
        prefix=Path(mysql).resolve().parents[4]
        lib=prefix/'opt/protobuf/lib'
        missing=lib/'libprotobuf-lite.37.0.0.dylib'
        src=lib/'libprotobuf-lite.37.1.0.dylib'
        if src.exists() and not missing.exists():
            folder=R/'libs'
            folder.mkdir(exist_ok=True)
            if not (folder/missing.name).exists():(folder/missing.name).symlink_to(src)
            libs['DYLD_LIBRARY_PATH']=str(folder)
    args=[mysql,'--no-defaults','--datadir='+str(db)]
    first=not db.exists()
    if first:subprocess.run(args+['--initialize-insecure'],env={**env,**libs},check=True)
    start(args+['--port=13316','--bind-address=127.0.0.1','--mysqlx=OFF','--socket='+str(R/'db.sock')],'mysql.log',**libs)
    wait_for(lambda:port_open(13316),'MySQL')
    if first:
        run(['mysql','--no-defaults','-h127.0.0.1','-P13316','-uroot'],input=("ALTER USER 'root'@'localhost' IDENTIFIED BY '"+env['MYSQL_ROOT_PASSWORD']+"';").encode())
    if not (R/'sql.ready').exists():
        run(['node_modules/.bin/tsx','scripts/init.ts'])
        (R/'sql.ready').touch()
    print('正在启动 ConfigNode 与 DataNode…',flush=True)
    start(['bash',str(iot/'sbin/start-confignode.sh')],'cn.log',MEMORY_SIZE='768M',IOTDB_HOME=str(iot))
    wait_for(lambda:port_open(10710),'ConfigNode')
    start(['bash',str(iot/'sbin/start-datanode.sh')],'dn.log',MEMORY_SIZE='1536M',IOTDB_HOME=str(iot))
    pwd=env['IOTDB_PASSWORD']
    if not (R/'auth.ready').exists():
        wait_for(lambda:iot_sql('SHOW VERSION','root').get('values'),'REST')
        if iot_sql("ALTER USER root SET PASSWORD '"+pwd+"'",'root','nonQuery').get('code')!=200:raise SystemExit('IoTDB 账号初始化失败')
        (R/'auth.ready').touch()
    wait_for(lambda:iot_sql('SHOW CLUSTER',pwd)['values'][2]==['Running','Running'],'IoTDB')
    if not (R/'ts.ready').exists():
        with (R/'import.log').open('w') as stream:run([sys.executable,'sql/iotdb/02_seed.py'],stdout=stream)
        (R/'ts.ready').touch()
    run(['npm','run','build'])
    app=start(['node_modules/.bin/tsx','api/index.ts'],'app.log')
    def ok():
        with urllib.request.urlopen('http://127.0.0.1:3100/api/health',timeout=3) as res:
            return 'iotdb' in json.load(res)
    wait_for(ok,'Web')
    print('衡测已启动 http://127.0.0.1:3100   按 Ctrl+C 停止本次启动的服务。',flush=True)
    app.wait()
def stop(*args):
    raise KeyboardInterrupt
signal.signal(signal.SIGTERM,stop)
try:main()
except KeyboardInterrupt:pass
finally:
    signal.signal(signal.SIGINT,signal.SIG_IGN)
    for p in reversed(proc):
        if p.poll() is None:
            try:os.killpg(p.pid,signal.SIGTERM);p.wait(20)
            except (ProcessLookupError,subprocess.TimeoutExpired):pass
