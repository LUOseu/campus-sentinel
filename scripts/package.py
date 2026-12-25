"""Pack only the approved coursework file list. Never include a live environment."""
from pathlib import Path
import sys,re,zipfile,hashlib
root=Path(__file__).resolve().parents[1]
files=(root/'scripts/files.txt').read_text(encoding='utf8').splitlines()
if len(sys.argv)!=2 or not re.fullmatch(r'[A-Za-z0-9_\u3400-\u9fff-]+',sys.argv[1]):
    sys.exit('用法 python3 scripts/package.py 学号-姓名')
out=root.parent/(sys.argv[1]+'.zip')
if out.exists():sys.exit('已有同名压缩包，请先将其移走或使用新文件名。')
for f in files:
    path=root/f
    if not path.is_file() or path.is_symlink() or root not in path.resolve().parents:
        sys.exit('文件缺失或不属于项目 '+f)
    if any(p in ['.runtime','node_modules','dist','.git','__pycache__'] or (p.startswith('.env') and p!='.env.example') for p in path.parts):
        sys.exit('禁止打包的路径 '+f)
    if path.suffix not in ['.png','.pdf','.docx']:
        raw=path.read_bytes()
        if re.search(rb'(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Temp!7[\da-f]{20})',raw):
            sys.exit('疑似凭据 '+f)
with zipfile.ZipFile(out,'x',zipfile.ZIP_DEFLATED,compresslevel=7) as z:
    for f in files:z.write(root/f,'campus-sentinel/'+f)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None and len(z.infolist())==len(set(files))
print(out)
print(len(files),'files / SHA-256',hashlib.sha256(out.read_bytes()).hexdigest())
