"""Synthetic HTTP gate. Requires ARTIFACT_ROOT from validate-backend-temporary.py.
Starts/stops only its own loopback JVM; never discovers a personal database.
"""
import os, pathlib, subprocess, sys, time, json, re, sqlite3, urllib.request, urllib.error, uuid, xml.etree.ElementTree as ET
from contextlib import closing
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
root = pathlib.Path(__file__).resolve().parents[1]
artifacts = pathlib.Path(sys.argv[1])
xml = next((artifacts / 'target/surefire-reports').glob('TEST-*.xml'))
props = {p.attrib['name']: p.attrib['value'] for p in ET.parse(xml).findall('./properties/property')}
classpath = os.pathsep.join((p for p in props['java.class.path'].split(os.pathsep) if not p.endswith('test-classes')))
data = artifacts / ('http-data-' + uuid.uuid4().hex)
data.mkdir()
env = dict(os.environ, SPRING_PROFILES_ACTIVE='isolated', FISCALSTUDY_PROJECT_ROOT=str(root), FISCALSTUDY_DATA_DIR=str(data), FISCALSTUDY_PORT='0', FISCALSTUDY_ALLOWED_ORIGINS='http://127.0.0.1:15173', FISCALSTUDY_ADMIN_TOKEN=uuid.uuid4().hex, FISCALSTUDY_ANKI_NETWORK_ALLOWED='false')
process = None
logfile = None
runtime_id = uuid.uuid4().hex

def stop():
    global process, logfile
    if process:
        try:
            request('POST', '/api/v1/system/runtime/shutdown', {'runId': runtime_id})
        except Exception:
            process.terminate()  # only this gate's owned Popen handle
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
        process = None
    if logfile:
        logfile.close()
        logfile = None

def start():
    global process, logfile, base
    logfile = (data / 'application.log').open('w', encoding='utf-8')
    settings = {
        'spring.profiles.active': 'isolated', 'spring.datasource.url': 'jdbc:sqlite:' + str(data / 'fiscalstudy.db'),
        'server.address': '127.0.0.1', 'server.port': '0',
        'fiscalstudy.project-root': str(root), 'fiscalstudy.data-dir': str(data),
        'fiscalstudy.python-executable': sys.executable,
        'fiscalstudy.staging-db': str(data / 'staging.db'), 'fiscalstudy.analytics-dir': str(data / 'analytics'),
        'fiscalstudy.acervo-root': str(data / 'materials'), 'fiscalstudy.event-origin': 'AUTOMATED_TEST',
        'fiscalstudy.security.allowed-origins': 'http://127.0.0.1:15173',
        'fiscalstudy.security.admin-token': env['FISCALSTUDY_ADMIN_TOKEN'],
        'fiscalstudy.anki.network-allowed': 'false', 'fiscalstudy.anki.enabled': 'false',
        'fiscalstudy.anki.auto-sync-enabled': 'false', 'fiscalstudy.anki.cloud-sync-enabled': 'false',
        'fiscalstudy.runtime-control.enabled': 'true', 'fiscalstudy.runtime-id': runtime_id,
    }
    arguments = ['--' + key + '=' + value for key, value in settings.items()]
    process = subprocess.Popen([str(pathlib.Path(props['java.home']) / 'bin' / ('java.exe' if os.name == 'nt' else 'java')), '-cp', classpath, 'com.fiscalstudy.backend.FiscalStudyApplication', *arguments], cwd=artifacts, env=env, stdout=logfile, stderr=subprocess.STDOUT)
    deadline = time.monotonic() + 75
    while time.monotonic() < deadline:
        content = (data / 'application.log').read_text(encoding='utf-8', errors='replace')
        match = re.search('Tomcat started on port (\\d+)', content)
        if match:
            base = 'http://127.0.0.1:' + match[1]
            return
        if process.poll() is not None:
            raise RuntimeError('Backend exited; inspect synthetic application.log')
        time.sleep(0.2)
    raise RuntimeError('Backend startup timeout')

def request(method, path, body=None, expected=200, origin='http://127.0.0.1:15173', content_type='application/json'):
    headers = {'Content-Type': content_type, 'Origin': origin, 'X-FiscalStudy-Admin-Token': env['FISCALSTUDY_ADMIN_TOKEN']}
    payload = body if isinstance(body, bytes) else (None if body is None else json.dumps(body).encode())
    req = urllib.request.Request(base + path, data=payload, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            status = response.status
            raw = response.read()
    except urllib.error.HTTPError as response:
        status = response.code
        raw = response.read()
    assert status == expected, (method, path, status, raw[:300])
    return json.loads(raw) if raw else None

def scalar(sql, args=()):
    with closing(sqlite3.connect(data / 'fiscalstudy.db')) as connection:
        return connection.execute(sql, args).fetchone()[0]
try:
    start()
    request('GET', '/api/v1/concursos')
    identity = request('GET', '/api/v1/system/runtime')
    assert identity['runId'] == runtime_id and identity['origin'] == 'AUTOMATED_TEST'
    assert pathlib.Path(identity['operationalDatabase']) == data / 'fiscalstudy.db'
    request('POST', '/api/v1/system/runtime/shutdown', {'runId': 'foreign'}, 409)
    request('GET', '/api/v1/concursos', expected=403, origin='http://127.0.0.1:5173')
    a = 'test-http-a'
    b = 'test-http-b'
    request('POST', '/api/v1/concursos', {'id': a, 'nome': 'Synthetic A', 'orgao': 'Synthetic tribunal'})
    request('POST', '/api/v1/concursos', {'id': a, 'nome': 'Overwrite', 'orgao': 'Other'}, 409)
    request('POST', '/api/v1/concursos/' + a + '/archive', {})
    request('POST', '/api/v1/concursos/' + a + '/activate', {})
    request('POST', '/api/v1/concursos/with-edital', {'concurso': {'id': b, 'nome': 'Synthetic B', 'orgao': 'Synthetic tribunal'}, 'editalPayload': {'versao': '1.0', 'materias': [{'id': 'm', 'nome': 'Math', 'topicos': [{'id': 't', 'nome': 'Addition', 'subtopicos': []}]}]}})
    curriculum = request('GET', '/api/v1/concursos/' + b + '/edital')
    assert curriculum['totalTopicos'] == 1
    print('PASS live HTTP: origins, contests, conflict, archive/activate, curriculum')
    # Same JSON/manual endpoints used by the batch wizard; no direct operational insert.
    source = request('POST', '/api/v1/ingestion/staging-files/manual',
                     {'filename':'synthetic-batch.json','banca':'SYNTHETIC','ano':2026,'orgao':'Synthetic tribunal','cargo':'Oficial'},201)
    staged = request('POST', '/api/v1/ingestion/staging-files/'+source['id']+'/questions/manual',
                     {'statement':'Synthetic JSON question','options':['A) One','B) Two','C) Three','D) Four'], 'correctOption':'B',
                      'gabaritoStatus':'DEFINITIVO','numeroOriginal':1,'disciplina':'Math','status':'SOURCE_VERIFIED'},201)
    publication_path = '/api/v1/ingestion/staging-publish?fileId='+source['id']
    published = request('POST', publication_path, {})
    assert published['status']=='SUCCESS' and published['published_count']==1
    assert request('POST', publication_path, {}) == published
    assert scalar("SELECT COUNT(*) FROM event_store WHERE event_type='IMPORT_RECEIVED' AND aggregate_id=?",(source['id'],))==1
    assert scalar('SELECT COUNT(*) FROM questions WHERE id=?',(staged['id'],))==1
    print('PASS live JSON: batch endpoints, configured Python/database/backup paths, atomic receipt, identical replay')
    ingestion_id = None
    if '--pdf' in sys.argv[2:]:
        pdf = data / 'synthetic.pdf'
        make_pdf = "import pymupdf,sys; doc=pymupdf.open(); page=doc.new_page(); page.insert_text((50,50),'QUESTAO 1\\nQuanto e 1 + 1?\\nA) Um\\nB) Dois\\nC) Tres\\nD) Quatro'); doc.save(sys.argv[1]); doc.close()"
        subprocess.run([sys.executable, '-c', make_pdf, str(pdf)], check=True, timeout=30, capture_output=True)
        ingestion_id = request('POST', '/api/v1/ingestion/sessions', {'concurso_id': b, 'cargo_codigo': 'SYNTHETIC', 'banca': 'SYNTHETIC'})['sessionId']
        boundary = uuid.uuid4().hex
        multipart = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="synthetic.pdf"\r\nContent-Type: application/pdf\r\n\r\n').encode() + pdf.read_bytes() + f'\r\n--{boundary}--\r\n'.encode()
        request('POST', '/api/v1/ingestion/sessions/' + ingestion_id + '/upload', multipart, content_type='multipart/form-data; boundary=' + boundary)
        request('POST', '/api/v1/ingestion/sessions/' + ingestion_id + '/process', {})
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            ingestion = request('GET', '/api/v1/ingestion/sessions/' + ingestion_id)
            if ingestion['status'] in {'AWAITING_REVIEW', 'FAILED', 'CANCELLED'}:
                break
            time.sleep(.2)
        assert ingestion['status'] == 'AWAITING_REVIEW', ingestion
        assert request('GET', '/api/v1/ingestion/sessions/' + ingestion_id + '/questions')
        assert (data / 'staging_pipeline' / ingestion_id / 'staging_state.json').is_file()
        print('PASS live PDF: upload, real configured Python extraction, isolated persisted staging awaiting review')
    with closing(sqlite3.connect(data / 'fiscalstudy.db')) as connection, connection:
        connection.execute('INSERT INTO questions(id,enunciado,options_json,correct_option,gabarito_status,disciplina,status) VALUES(\'http-q\',\'Synthetic question\',\'["A yes","B no","C third","D fourth"]\',\'A\',\'DEFINITIVO\',\'Math\',\'VALIDADA\')')
    request('POST', '/api/v1/question-classification/questions/http-q', {'topicId': curriculum['topicos'][0]['id'], 'status': 'CONFIRMED', 'confidence': 1, 'origin': 'HUMAN', 'reviewer': 'SYNTHETIC_TEST_FIXTURE', 'evidence': 'Synthetic HTTP contract test only'})
    request('POST', '/api/v1/question-classification/questions/'+staged['id'], {'topicId':curriculum['topicos'][0]['id'], 'status':'CONFIRMED', 'confidence':1, 'origin':'HUMAN', 'reviewer':'SYNTHETIC_TEST_FIXTURE','evidence':'Synthetic JSON contract test only'})
    assert scalar('SELECT COUNT(*) FROM question_topic_classifications qc JOIN edital_topicos t ON qc.topic_id=t.id WHERE qc.question_id=? AND t.concurso_id=?',(staged['id'],a))==0
    assert request('GET','/api/v1/questions/batch?concursoId='+a)==[]
    scoped_ids={q['questionId'] for q in request('GET','/api/v1/questions/batch?concursoId='+b)}
    assert {'http-q',staged['id']} <= scoped_ids
    assert request('POST',publication_path,{}) == published
    assert len(request('GET', '/api/v1/question-classification/questions/http-q')) == 1
    session = 'test-http-session'
    attempt = str(uuid.uuid4())
    request('POST', '/api/v1/sessions/start', {'sessionId': session})
    answer = {'attemptId': attempt, 'sessionId': session, 'selectedOption': 'B', 'confidenceLevel': 4, 'activeTimeMs': 2000, 'usedHelp': False}
    for retry in range(2):
        assert request('POST', '/api/v1/questions/http-q/attempts', answer)['isCorrect'] is False
    request('POST', '/api/v1/questions/http-q/attempts', dict(answer, selectedOption='A'), 409)
    assert scalar('SELECT COUNT(*) FROM event_store WHERE event_id=?', ('attempt:' + attempt,)) == 1
    assert json.loads(scalar('SELECT payload_json FROM event_store WHERE event_id=?', ('attempt:' + attempt,)))['origin'] == 'AUTOMATED_TEST'
    annotation = {'annotationId': str(uuid.uuid4()), 'sessionId': session, 'causaErro': 'E3'}
    for retry in range(2):
        request('POST', '/api/v1/questions/http-q/attempts/' + attempt + '/annotations', annotation)
    summary = request('GET', '/api/v1/sessions/' + session + '/summary')
    assert summary['totalAnswered'] == 1 and summary['correctCount'] == 0
    assert summary['errorDistribution']['E3'] == 1
    request('POST', '/api/v1/sessions/end', {'sessionId': session})
    recording = {'sessionId': session, 'concursoId': b, 'durationSeconds': 30, 'questoesFeitas': 1, 'questoesAcertadas': 0}
    for retry in range(2):
        request('POST', '/api/v1/study-sessions/record', recording)
    request('POST', '/api/v1/study-sessions/record', dict(recording, durationSeconds=31), 409)
    print('PASS live HTTP: incorrect answer, stable retry, conflicts, end/record event uniqueness')
    request('POST','/api/v1/revisoes/agendar',{'sessionId':session,'concursoId':b,'disciplina':'Math','topico':'Addition','origem':'SYNTHETIC_HTTP_FIXTURE'})
    revision_id=scalar('SELECT id FROM revision_calendar WHERE concurso_id=? ORDER BY data_agendada LIMIT 1',(b,))
    request('GET','/api/v1/revisoes/'+revision_id+'/execucao')
    request('POST','/api/v1/revisoes/'+revision_id+'/tentativa',{'recuperouComSucesso':True,'nivelConfianca':3,'respostaEvocacao':'Synthetic recall','tempoSegundos':10,'sessionId':session})
    # Recording recall already completes the revision. A second completion is refused.
    request('POST','/api/v1/revisoes/'+revision_id+'/concluir',{'taxaAcerto':1,'sessionId':session},404)
    assert request('GET','/api/v1/revisoes/agenda?concursoId='+b)['concluidas']
    assert scalar('SELECT COUNT(*) FROM revision_calendar WHERE concurso_id=?',(a,))==0
    print('PASS live HTTP: scoped batches, review scheduling/execution/completion, separate contest history')
    backup = request('POST', '/api/v1/system/backup/create', {'label': 'SYNTHETIC_HTTP'})
    backups = request('GET', '/api/v1/system/backup/list')
    filename = next((p.name for p in (data / 'backups').glob('*SYNTHETIC_HTTP.db')))
    restored = request('POST', '/api/v1/system/backup/restore', {'filename': filename})
    assert restored['mainDatabaseUnchanged'] and restored['requiresRestart']
    with closing(sqlite3.connect(restored['preparedDatabase'])) as connection:
        assert connection.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
        assert not connection.execute('PRAGMA foreign_key_check').fetchall()
        assert connection.execute('SELECT COUNT(*) FROM event_store WHERE event_id=?', ('attempt:' + attempt,)).fetchone()[0] == 1
    stop()
    start()
    request('POST', '/api/v1/study-sessions/record', recording)
    assert scalar("SELECT COUNT(*) FROM event_store WHERE event_type='STUDY_SESSION_RECORDED' AND session_id=?", (session,)) == 1
    assert scalar('SELECT nome FROM concursos WHERE id=?', (a,)) == 'Synthetic A'
    if ingestion_id:
        assert request('GET', '/api/v1/ingestion/sessions/' + ingestion_id)['status'] == 'AWAITING_REVIEW'
    assert request('POST',publication_path,{}) == published
    assert scalar("SELECT COUNT(*) FROM event_store WHERE event_type='IMPORT_RECEIVED' AND aggregate_id=?",(source['id'],))==1
    print('PASS live HTTP: verified backup/restoration, persisted restart, idempotent recovery')
    print('SYNTHETIC_ARTIFACT_ROOT=' + str(data))
    print('SYNTHETIC_SQLITE_BYTES='+str((data/'fiscalstudy.db').stat().st_size))
finally:
    stop()
