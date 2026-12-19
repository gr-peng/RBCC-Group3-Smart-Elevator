"""Run the built local game and FastAPI on Windows. No system certificate changes."""
import argparse
import datetime as dt
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess as sp
import sys
import time
import urllib.request
import webbrowser
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID, ExtendedKeyUsageOID
import qrcode

ROOT = Path(__file__).resolve().parent
DIR = ROOT / '.vr-local'
LOCAL = 'http://127.0.0.1:5173/admin'
http = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def reachable(url):
    try:
        with http.open(url,timeout=1.5) as response:
            return response.status == 200
    except OSError:
        return False

def wifi():
    command = """
    Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.HardwareInterface -and $_.NetAdapter.Status -eq 'Up' } |
      Sort-Object @{Expression={if ($_.InterfaceAlias -match 'WLAN|Wi-Fi') {0}else{1}}} |
      ForEach-Object { $_.IPv4Address.IPAddress }
    """
    for ip in sp.check_output(['powershell.exe','-NoProfile','-Command',command],text=True).splitlines():
        if ip.strip() and ipaddress.ip_address(ip.strip()).is_private and not ip.startswith('169.254.'):
            return ip.strip()
    raise RuntimeError('No private Wi-Fi address found. Connect the laptop and iPhone to the same LAN.')

def tls(ip):
    # One dedicated short-lived issuer for one IP. Only the server key is persisted.
    now = dt.datetime.now(dt.timezone.utc)
    root = DIR/'root.cer'
    pem = DIR/'server.pem'
    keyfile = DIR/'key.pem'
    if root.exists() and pem.exists() and keyfile.exists():
        leaf = x509.load_pem_x509_certificate(pem.read_bytes())
        ca = x509.load_der_x509_certificate(root.read_bytes())
        addresses = leaf.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        if (ipaddress.ip_address(ip) in addresses.get_values_for_type(x509.IPAddress)
            and leaf.not_valid_after_utc > now+dt.timedelta(hours=1)):
            return ca
    def name(label):
        return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, label)])
    signer = ec.generate_private_key(ec.SECP256R1())
    key = ec.generate_private_key(ec.SECP256R1())
    issuer = name('Space Matters VR '+ip+' '+now.strftime('%m%d'))
    def cert(subject, private, is_ca):
        return (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer)
                .public_key(private.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now-dt.timedelta(minutes=10)).not_valid_after(now+dt.timedelta(days=7))
                .add_extension(x509.BasicConstraints(ca=is_ca,path_length=0 if is_ca else None),critical=True)
                .add_extension(x509.KeyUsage(not is_ca,False,False,False,False,is_ca,is_ca,False,False),critical=True)
                .add_extension(x509.SubjectKeyIdentifier.from_public_key(private.public_key()),False)
                .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(signer.public_key()),False))
    ca=cert(issuer,signer,True).sign(signer,hashes.SHA256())
    leaf=(cert(name(ip),key,False)
          .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(ip))]),False)
          .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),False)
          .sign(signer,hashes.SHA256()))
    root.write_bytes(ca.public_bytes(serialization.Encoding.DER))
    pem.write_bytes(leaf.public_bytes(serialization.Encoding.PEM))
    keyfile.write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    return ca

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--ip')
    parser.add_argument('--no-browser',action='store_true')
    parser.add_argument('--stop',action='store_true')
    args=parser.parse_args()
    DIR.mkdir(exist_ok=True)
    flag=DIR/'stop'
    if args.stop:
        flag.touch()
        return
    if reachable('http://127.0.0.1:5173/connect-info'):
        if not args.no_browser:
            webbrowser.open(LOCAL)
        return
    ip=str(ipaddress.IPv4Address(args.ip or wifi()))
    if not ipaddress.ip_address(ip).is_private or ipaddress.ip_address(ip).is_loopback:
        raise ValueError('Please select a private LAN IPv4 address.')
    node=shutil.which('node') or str(Path(sys.base_prefix).parent/'node/bin/node.exe')
    if not Path(node).is_file():
        raise RuntimeError('Install Node.js 22 or newer.')
    for file in [DIR/'gateway.cjs', ROOT/'web/dist/index.html']:
        if not file.exists():
            raise RuntimeError(f'Build web first: missing {file}')
    model_dir = DIR / 'qwen'
    weights = model_dir / 'model.safetensors'
    if os.getenv('SM_QWEN', '0') == '1' and weights.is_file():
        if weights.stat().st_size != 4255140312:
            raise RuntimeError('Incomplete Qwen3-VL-2B weights. Finish the model download first.')
        with weights.open('rb') as file:
            digest = hashlib.file_digest(file, 'sha256').hexdigest()
        if digest != '7de1838c87a5349b016c26a1c3f7d2bc400a3d485f95ef39a7059ffd734977a0':
            raise RuntimeError('Qwen3-VL-2B weight verification failed.')
        os.environ['SM_QWEN_DIR'] = str(model_dir)
        os.environ['HF_HUB_OFFLINE'] = '1'
        os.environ['TOKENIZERS_PARALLELISM'] = 'false'
    ca=tls(ip)
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port=s.getsockname()[1]
    conf=dict(ip=ip,preview=secrets.token_urlsafe(20),secure=secrets.token_urlsafe(20),
              fingerprint=hashlib.sha256((DIR/'root.cer').read_bytes()).hexdigest().upper(),
              expires=ca.not_valid_after_utc.astimezone().strftime('%Y-%m-%d %H:%M'),backendPort=port)
    (DIR/'join.json').write_text(json.dumps(conf),encoding='utf8')
    for mode,base in [('preview',f'http://{ip}:5173'),('secure',f'https://{ip}:8443')]:
        qrcode.make(base+'/enter?k='+conf[mode], box_size=6, border=4).save(DIR/(mode+'.png'))
    flag.unlink(missing_ok=True)
    children=[]
    def launch(command,cwd,log):
        with (DIR/log).open('w',encoding='utf8') as output:
            children.append(sp.Popen(command,cwd=cwd,stdout=output,stderr=sp.STDOUT))
    def wait(url):
        for _ in range(80):
            if any(p.poll() is not None for p in children):
                raise RuntimeError('Startup failed. Check .vr-local logs.')
            if reachable(url):
                return
            time.sleep(.3)
        raise RuntimeError('Server did not become ready.')
    try:
        launch([sys.executable,'-m','uvicorn','main:app','--host','127.0.0.1','--port',str(port),
                '--no-access-log','--ws','websockets-sansio'],ROOT/'backend','api.log')
        wait(f'http://127.0.0.1:{port}/health')
        launch([node,str(DIR/'gateway.cjs')],ROOT,'gateway.log')
        wait('http://127.0.0.1:5173/health')
        print('Space Matters VR | '+LOCAL+' | Wi-Fi: '+ip,flush=True)
        if not args.no_browser:
            webbrowser.open(LOCAL)
        while all(p.poll() is None for p in children) and not flag.exists():
            time.sleep(.5)
    except KeyboardInterrupt:
        pass
    finally:
        for p in reversed(children):
            if p.poll() is None:
                p.terminate()
                p.wait(timeout=5)

if __name__=='__main__':
    main()
