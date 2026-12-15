"""Local-only supervisor. Explicit paths, synthetic default, owned child processes only.

No discovery of databases, cleanup, tool installation or background windows.
Run doctor, then prepare, then start; Ctrl+C or stop shuts down the owned runtime.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024 ** 2


def configuration(path=None):
    raw = json.loads(Path(path).read_text(encoding='utf-8-sig')) if path else {}
    allowed = {'environment','codeRoot','dataDir','stagingDir','materialsDir','backupDir','artifactsDir',
               'dependenciesDir','mavenRepository','javaHome','mavenHome','python','node','rscript','rLibs',
               'backendPort','frontendPort'}
    if set(raw) - allowed:
        raise ValueError('Configuração desconhecida: ' + ', '.join(sorted(set(raw) - allowed)))
    mode = raw.get('environment', 'synthetic')
    if mode not in {'synthetic', 'personal'}:
        raise ValueError('environment deve ser synthetic ou personal')
    base = Path(os.environ.get('LOCALAPPDATA', str(Path.home() / '.local/share'))) / 'FiscalStudy'
    cfg = {'environment': mode, 'codeRoot': str(ROOT), 'backendPort': 18080, 'frontendPort': 15173,
           'python': sys.executable, 'node': shutil.which('node'), **raw}
    for key, default in {'dataDir': base / mode / 'data', 'stagingDir': base / mode / 'staging',
                         'materialsDir': base / mode / 'materials', 'backupDir': base / mode / 'backups',
                         'artifactsDir': base / mode / 'artifacts', 'dependenciesDir': base / 'dependencies/frontend',
                         'mavenRepository': Path.home() / '.m2/repository'}.items():
        cfg[key] = str(Path(raw.get(key, default)).expanduser().resolve())
    cfg['codeRoot'] = str(Path(cfg['codeRoot']).expanduser().resolve())
    # Reject aliasing before creating anything. Personal and synthetic trees must be disjoint.
    paths = [Path(cfg[k]) for k in ['codeRoot','dataDir','stagingDir','materialsDir','backupDir','artifactsDir','dependenciesDir']]
    for i, first in enumerate(paths):
        for second in paths[i + 1:]:
            if first == second or first in second.parents or second in first.parents:
                raise ValueError(f'Diretórios devem ser separados, sem sobreposição: {first} / {second}')
    for key in ['backendPort','frontendPort']:
        if type(cfg[key]) is not int or not 1024 <= cfg[key] <= 65535:
            raise ValueError(key + ' deve ser uma porta entre 1024 e 65535')
    if cfg['backendPort'] == cfg['frontendPort']:
        raise ValueError('API e frontend precisam de portas distintas')
    return cfg


def run(command, **kwargs):
    result = subprocess.run([str(v) for v in command], text=True, capture_output=True, **kwargs)
    if result.returncode:
        raise RuntimeError(f'Comando falhou ({result.returncode}): {command[0]}\n{result.stdout[-2000:]}\n{result.stderr[-2000:]}')
    return result.stdout


def free_space(path):
    probe = Path(path)
    while not probe.exists():
        probe = probe.parent
    return shutil.disk_usage(probe).free


def port_free(port):
    with socket.socket() as listener:
        if os.name == 'nt':
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        listener.bind(('127.0.0.1', port))


def tools(cfg):
    candidates = [cfg.get('javaHome'), os.environ.get('JAVA_HOME')]
    if os.name == 'nt':
        candidates += [str(p) for p in Path('C:/Program Files/Java').glob('jdk-17*')]
    executable = shutil.which('javac')
    if executable:
        candidates.append(str(Path(executable).resolve().parents[1]))
    java_home = None
    suffix = '.exe' if os.name == 'nt' else ''
    for candidate in filter(None, candidates):
        javac = Path(candidate) / 'bin' / ('javac' + suffix)
        if javac.exists() and re.search(r'javac 17\.', run([javac, '-version'])):
            java_home = str(Path(candidate).resolve())
            break
    if not java_home:
        raise RuntimeError('JDK 17 completo ausente. Configure javaHome; Java 8 do PATH não será usado.')
    cfg['javaHome'] = java_home
    version = run([cfg['python'], '-c', 'import fitz,sqlite3,sys; print(sys.version.split()[0],fitz.VersionBind,sqlite3.sqlite_version)']).strip()
    node = cfg.get('node')
    if not node:
        raise RuntimeError('Node ausente. Configure node com instalação existente.')
    node_version = run([node, '--version']).strip()
    major, minor = map(int, node_version.lstrip('v').split('.')[:2])
    if not (major == 20 and minor >= 19 or major == 22 and minor >= 12 or major > 22):
        raise RuntimeError('Node incompatível com Vite: requer ^20.19 ou >=22.12')
    maven = cfg.get('mavenHome') or os.environ.get('FISCALSTUDY_MAVEN_HOME')
    if not maven:
        cached = sorted((Path.home()/'.m2/wrapper/dists').glob('apache-maven-*/**/lib/maven-core-*.jar'),
                        key=lambda p: tuple(map(int,re.search(r'maven-core-(\d+)\.(\d+)\.(\d+)',p.name).groups())))
        maven = str(cached[-1].parent.parent) if cached else None
    if not maven or not (Path(maven) / 'boot').is_dir():
        raise RuntimeError('Maven em cache ausente. Configure mavenHome; nenhum download automático será feito.')
    cfg['mavenHome'] = maven
    rscript = cfg.get('rscript') or os.environ.get('FISCALSTUDY_RSCRIPT') or shutil.which('Rscript')
    if not rscript and os.name == 'nt':
        candidates = sorted(Path('C:/Program Files/R').glob('R-*/bin/Rscript.exe'))
        rscript = str(candidates[-1]) if candidates else None
    if not rscript:
        raise RuntimeError('Rscript ausente. Configure rscript com a instalação existente.')
    cfg['rscript'] = rscript
    rversion = run([rscript, '--version']).strip()
    return {'javaHome': java_home, 'pythonPyMuPDFSQLite': version, 'node': node_version, 'mavenHome': maven, 'R': rversion}


def doctor(cfg, preparing=False):
    versions = tools(cfg)
    minimum = (256 if preparing else 128) * MIB
    evidence = {}
    for key in ['dataDir','stagingDir','materialsDir','backupDir','artifactsDir','dependenciesDir','mavenRepository']:
        path = Path(cfg[key])
        available = free_space(path)
        evidence[key] = {'path': str(path), 'freeMiB': available // MIB}
        if available < minimum:
            raise RuntimeError(f'{key}: apenas {available//MIB} MiB livres; requer {minimum//MIB} MiB. Libere espaço autorizado ou configure outro volume fixo local; nada foi excluído.')
        # Doctor never opens database files or hydrates code/material contents.
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ('.fiscalstudy-write-probe-' + uuid.uuid4().hex)
        with probe.open('xb') as handle:
            handle.write(b'probe')
        probe.unlink()
    for key in ['backendPort','frontendPort']:
        try:
            port_free(cfg[key])
        except OSError as exc:
            raise RuntimeError(f'Porta {cfg[key]} ocupada/indisponível. Não encerre processo desconhecido; configure outra porta. Windows: Get-NetTCPConnection -LocalPort {cfg[key]}') from exc
    print(json.dumps({'status':'PASS','environment':cfg['environment'],'tools':versions,'directories':evidence,
                      'API':f"http://127.0.0.1:{cfg['backendPort']}", 'frontend':f"http://127.0.0.1:{cfg['frontendPort']}"}, ensure_ascii=False, indent=2), flush=True)


def isolated_env(cfg):
    env = {k:v for k,v in os.environ.items() if not k.startswith(('SPRING_', 'FISCALSTUDY_', 'VITE_'))
           and k not in {'JAVA_TOOL_OPTIONS','JDK_JAVA_OPTIONS','_JAVA_OPTIONS','MAVEN_OPTS','MAVEN_ARGS','NODE_OPTIONS'}}
    env.update(JAVA_HOME=cfg['javaHome'], FISCALSTUDY_MAVEN_HOME=cfg['mavenHome'],
               FISCALSTUDY_PYTHON=cfg['python'], FISCALSTUDY_RSCRIPT=cfg['rscript'],
               TEMP=cfg['artifactsDir'], TMP=cfg['artifactsDir'], TMPDIR=cfg['artifactsDir'])
    env['PATH'] = str(Path(cfg['javaHome'])/'bin') + os.pathsep + str(Path(cfg['rscript']).parent) + os.pathsep + env.get('PATH','')
    if os.name == 'nt':
        env.update(LC_ALL='C', LANG='C')
    if cfg.get('rLibs'):
        env['FISCALSTUDY_R_LIBS'] = cfg['rLibs']
        env['R_LIBS_USER'] = cfg['rLibs']
    return env


def source_hash(cfg):
    root = Path(cfg['codeRoot'])
    digest = hashlib.sha256()
    for path in sorted((root/'backend/src').rglob('*')):
        if path.is_file():
            digest.update(str(path.relative_to(root)).encode())
            digest.update(path.read_bytes())
    digest.update((root/'backend/pom.xml').read_bytes())
    return digest.hexdigest()


def prepare(cfg, install_frontend=False):
    root = Path(cfg['codeRoot'])
    env = isolated_env(cfg)
    if install_frontend:
        if free_space(cfg['dependenciesDir']) < 384 * MIB:
            raise RuntimeError('Instalação frontend requer 384 MiB livres para dependências, cache e reserva. Nada foi instalado.')
        deps = Path(cfg['dependenciesDir'])
        for name in ['package.json','package-lock.json']:
            shutil.copyfile(root/'frontend'/name, deps/name)
        npm = Path(cfg['node']).parent / ('npm.cmd' if os.name == 'nt' else 'npm')
        # Exact lockfile, no lifecycle scripts, no global installs.
        command = [str(npm),'ci','--ignore-scripts','--no-audit','--no-fund']
        if os.name == 'nt':
            command = ['cmd','/d','/c',*command]
        print(run(command, cwd=deps, env=env), flush=True)
    if not (Path(cfg['dependenciesDir'])/'node_modules/vite/package.json').is_file():
        raise RuntimeError('Dependências frontend ausentes. Execute prepare --install-frontend após revisar o lockfile e espaço disponível.')
    output = run([cfg['python'],root/'scripts/validate-backend-temporary.py',
                  '-Dmaven.repo.local='+cfg['mavenRepository'], '-Dtest=SchemaBootstrapIntegrationTest','test'], env=env, cwd=root)
    print(output, flush=True)
    match = re.search(r'^ARTIFACT_ROOT=(.+)$', output, re.M)
    if not match:
        raise RuntimeError('Preparação sem ARTIFACT_ROOT; consulte o log.')
    artifact = Path(match[1].strip())
    xml = next((artifact/'target/surefire-reports').glob('TEST-*.xml'))
    props = {p.attrib['name']:p.attrib['value'] for p in ET.parse(xml).findall('./properties/property')}
    classpath = os.pathsep.join(p for p in props['java.class.path'].split(os.pathsep) if not p.endswith('test-classes'))
    manifest = {'sourceHash':source_hash(cfg), 'codeRoot':cfg['codeRoot'], 'classpath':classpath,
                'javaHome':cfg['javaHome'], 'artifact':str(artifact),
                'frontendLockHash':hashlib.sha256((root/'frontend/package-lock.json').read_bytes()).hexdigest()}
    (Path(cfg['artifactsDir'])/'prepared.json').write_text(json.dumps(manifest,indent=2), encoding='utf-8')


def state_path(cfg):
    return Path(cfg['artifactsDir'])/'runtime.json'


def api(cfg, token, suffix='', body=None):
    request = urllib.request.Request(f"http://127.0.0.1:{cfg['backendPort']}/api/v1/system/runtime"+suffix,
        headers={'X-FiscalStudy-Admin-Token':token, 'Content-Type':'application/json'},
        data=None if body is None else json.dumps(body).encode(), method='GET' if body is None else 'POST')
    with urllib.request.urlopen(request, timeout=3) as response:
        return json.load(response)


def verify_identity(cfg, state, identity):
    expected = {'runId':state['runId'], 'pid':state['backendPid'],
                'origin':'AUTOMATED_TEST' if cfg['environment']=='synthetic' else 'REAL_STUDY',
                'operationalDatabase':str(Path(cfg['dataDir'])/'fiscalstudy.db')}
    if any(identity.get(k) != v for k,v in expected.items()):
        raise RuntimeError('Identidade da API diverge do processo iniciado. Nenhum processo será encerrado.')


def stop(cfg):
    state = json.loads(state_path(cfg).read_text(encoding='utf-8'))
    verify_identity(cfg, state, api(cfg,state['token']))
    api(cfg,state['token'],'/shutdown',{'runId':state['runId']})
    deadline = time.monotonic()+30
    while state_path(cfg).exists() and time.monotonic()<deadline:
        time.sleep(.2)
    if state_path(cfg).exists():
        raise RuntimeError('API recebeu shutdown, mas o supervisor ainda não encerrou. Consulte backend.log/frontend.log; não finalize processos por PID.')
    print('PASS: processos próprios encerrados pelo supervisor.')


def start(cfg, authorize_personal=False):
    if cfg['environment']=='personal' and not authorize_personal:
        raise RuntimeError('Ambiente pessoal requer --authorize-personal explícito. Homologação usa synthetic.')
    marker = Path(cfg['dataDir'])/'.fiscalstudy-environment'
    roots = [Path(cfg[k]) for k in ['dataDir','stagingDir','materialsDir','backupDir']]
    for directory in roots:
        sentinel = directory/'.fiscalstudy-environment'
        if sentinel.exists():
            if sentinel.read_text().strip()!=cfg['environment']:
                raise RuntimeError('Diretório pertence a outro ambiente: '+str(directory))
        elif cfg['environment']=='synthetic' and any(directory.iterdir()):
            raise RuntimeError('Synthetic recusa diretório preexistente sem marcador: '+str(directory))
    manifest = json.loads((Path(cfg['artifactsDir'])/'prepared.json').read_text(encoding='utf-8'))
    if manifest['sourceHash']!=source_hash(cfg) or manifest['codeRoot']!=cfg['codeRoot'] or manifest['javaHome']!=cfg['javaHome']:
        raise RuntimeError('Código/JDK mudou após preparação. Execute prepare novamente.')
    lock_hash = hashlib.sha256((Path(cfg['codeRoot'])/'frontend/package-lock.json').read_bytes()).hexdigest()
    if manifest['frontendLockHash']!=lock_hash or hashlib.sha256((Path(cfg['dependenciesDir'])/'package-lock.json').read_bytes()).hexdigest()!=lock_hash:
        raise RuntimeError('Lockfile frontend diverge da preparação. Execute prepare --install-frontend.')
    state = {'runId':uuid.uuid4().hex, 'token':uuid.uuid4().hex, 'backendPid':None}
    path = state_path(cfg)
    # Exclusive ownership prevents a second launcher from replacing a live run's identity.
    with path.open('x',encoding='utf-8') as handle:
        json.dump(state,handle)
    backend = frontend = None
    logs = []
    try:
        for directory in roots:
            (directory/'.fiscalstudy-environment').write_text(cfg['environment'], encoding='utf-8')
        settings = {
            'spring.profiles.active':'isolated', 'server.address':'127.0.0.1','server.port':str(cfg['backendPort']),
            'server.shutdown':'graceful','spring.lifecycle.timeout-per-shutdown-phase':'20s',
            'spring.datasource.url':'jdbc:sqlite:'+str(Path(cfg['dataDir'])/'fiscalstudy.db'),
            'fiscalstudy.project-root':cfg['codeRoot'], 'fiscalstudy.data-dir':cfg['dataDir'],
            'fiscalstudy.staging-db':str(Path(cfg['stagingDir'])/'staging.db'), 'fiscalstudy.backup-dir':cfg['backupDir'],
            'fiscalstudy.acervo-root':cfg['materialsDir'], 'fiscalstudy.analytics-dir':str(Path(cfg['artifactsDir'])/'analytics'),
            'fiscalstudy.python-executable':cfg['python'], 'fiscalstudy.event-origin':'AUTOMATED_TEST' if cfg['environment']=='synthetic' else 'REAL_STUDY',
            'fiscalstudy.security.allowed-origins':f"http://127.0.0.1:{cfg['frontendPort']}",
            'fiscalstudy.security.admin-token':state['token'], 'fiscalstudy.runtime-id':state['runId'],
            'fiscalstudy.runtime-control.enabled':'true', 'fiscalstudy.anki.enabled':'false',
            'fiscalstudy.anki.network-allowed':'false','fiscalstudy.anki.auto-sync-enabled':'false','fiscalstudy.anki.cloud-sync-enabled':'false'}
        env = isolated_env(cfg)
        java = Path(cfg['javaHome'])/'bin'/('java.exe' if os.name=='nt' else 'java')
        for name in ['backend','frontend']:
            logs.append((Path(cfg['artifactsDir'])/(name+'.log')).open('w',encoding='utf-8'))
        backend = subprocess.Popen([str(java),'-cp',manifest['classpath'],'com.fiscalstudy.backend.FiscalStudyApplication',
                                    *['--'+k+'='+v for k,v in settings.items()]], cwd=manifest['artifact'],env=env,stdout=logs[0],stderr=subprocess.STDOUT)
        state['backendPid']=backend.pid
        path.write_text(json.dumps(state),encoding='utf-8')
        deadline=time.monotonic()+75
        while True:
            if backend.poll() is not None:
                raise RuntimeError('Backend encerrou na inicialização. Consulte '+str(Path(cfg['artifactsDir'])/'backend.log'))
            try:
                identity=api(cfg,state['token'])
                verify_identity(cfg,state,identity)
                break
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                if time.monotonic()>deadline:
                    raise RuntimeError('API indisponível após 75s. Consulte backend.log.')
                time.sleep(.3)
        frontend = subprocess.Popen([cfg['node'],str(Path(cfg['codeRoot'])/'scripts/start-isolated-frontend.mjs'),
                str(cfg['backendPort']),str(cfg['frontendPort']),cfg['dependenciesDir'],str(Path(cfg['artifactsDir'])/'vite-cache')],
                cwd=cfg['codeRoot'],env=env,stdin=subprocess.PIPE,stdout=logs[1],stderr=subprocess.STDOUT)
        deadline=time.monotonic()+30
        while True:
            if frontend.poll() is not None:
                raise RuntimeError('Frontend encerrou. Consulte frontend.log; confira as dependências.')
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{cfg['frontendPort']}/api/v1/concursos",timeout=3) as response:
                    if response.status==200:
                        break
            except (urllib.error.URLError,TimeoutError,ConnectionError):
                if time.monotonic()>deadline:
                    raise RuntimeError('Proxy frontend/API indisponível. Consulte frontend.log.')
                time.sleep(.3)
        print(f"PASS: {cfg['environment']} | http://127.0.0.1:{cfg['frontendPort']} | API 127.0.0.1:{cfg['backendPort']} | Ctrl+C para encerrar",flush=True)
        while backend.poll() is None and frontend.poll() is None:
            time.sleep(.3)
        if backend.poll() is None:
            raise RuntimeError('Frontend encerrou inesperadamente; encerrando backend próprio.')
    except KeyboardInterrupt:
        print('Encerrando processos próprios...',flush=True)
    finally:
        if backend and backend.poll() is None:
            try:
                verify_identity(cfg,state,api(cfg,state['token']))
                api(cfg,state['token'],'/shutdown',{'runId':state['runId']})
                backend.wait(timeout=25)
            except (Exception,KeyboardInterrupt):
                # Popen owns an OS handle, never a discovered/reused PID.
                backend.terminate()
                backend.wait(timeout=10)
        if frontend and frontend.poll() is None:
            frontend.stdin.close()
            try:
                frontend.wait(timeout=10)
            except subprocess.TimeoutExpired:
                frontend.terminate()
                frontend.wait(timeout=10)
        for log in logs:
            log.close()
        path.unlink(missing_ok=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['doctor','prepare','start','stop'],default='doctor',nargs='?')
    parser.add_argument('--config')
    parser.add_argument('--install-frontend',action='store_true')
    parser.add_argument('--authorize-personal',action='store_true')
    args=parser.parse_args()
    try:
        cfg=configuration(args.config)
        if args.action=='stop':
            stop(cfg)
            return 0
        if cfg['environment']=='personal' and args.action!='doctor' and not args.authorize_personal:
            raise RuntimeError('Ambiente pessoal requer autorização explícita --authorize-personal.')
        doctor(cfg,preparing=args.action=='prepare')
        if args.action=='prepare':
            prepare(cfg,args.install_frontend)
        elif args.action=='start':
            start(cfg,args.authorize_personal)
        return 0
    except (Exception,KeyboardInterrupt) as exc:
        print('FAIL: '+str(exc),file=sys.stderr)
        return 1


if __name__=='__main__':
    sys.exit(main())
