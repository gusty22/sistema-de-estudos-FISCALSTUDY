"""Publication receipts and file scoping, exclusively on disposable SQLite fixtures."""
import sqlite3
import unittest
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from test_complete_ingestion_lifecycle import TestCompleteIngestionLifecycle
from ingestion.publish_verified import publish_questions, create_physical_backup


class PublicationIntegrityTest(unittest.TestCase):
    setUp = TestCompleteIngestionLifecycle.setUp
    tearDown = TestCompleteIngestionLifecycle.tearDown

    def test_receipt_is_stable_when_equal_sort_keys_have_reversed_storage_order(self):
        with closing(sqlite3.connect(self.staging_db)) as connection, connection:
            columns = [r[1] for r in connection.execute('PRAGMA table_info(staging_questions)')]
            original = list(connection.execute('SELECT * FROM staging_questions').fetchone())
            original[columns.index('id')] = 'stg_q_02'
            connection.execute('INSERT INTO staging_questions VALUES ('+','.join('?' for _ in columns)+')', original)
        first = self.publish()
        with closing(sqlite3.connect(self.staging_db)) as connection, connection:
            rows = connection.execute('SELECT * FROM staging_questions ORDER BY id DESC').fetchall()
            connection.execute('DELETE FROM staging_questions')
            connection.executemany('INSERT INTO staging_questions VALUES ('+','.join('?' for _ in columns)+')', rows)
        self.assertEqual(first, self.publish())
        self.assertEqual(1, self.scalar("SELECT COUNT(*) FROM event_store WHERE event_type='IMPORT_RECEIVED'"))

    def publish(self):
        return publish_questions(self.staging_db, self.operational_db, self.backup_dir, file_id="file_01")

    def scalar(self, sql):
        with closing(sqlite3.connect(self.operational_db)) as connection:
            return connection.execute(sql).fetchone()[0]

    def test_lost_acknowledgment_replay_keeps_one_audit_event(self):
        first = self.publish()
        replay = self.publish()
        self.assertEqual(first, replay)
        self.assertEqual(1, self.scalar("SELECT COUNT(*) FROM event_store WHERE event_type='IMPORT_RECEIVED'"))

    def test_changed_content_does_not_rewrite_a_published_question(self):
        self.publish()
        before = self.scalar("SELECT enunciado FROM questions WHERE id='stg_q_01'")
        with closing(sqlite3.connect(self.staging_db)) as connection, connection:
            connection.execute("UPDATE staging_questions SET statement='Conflicting replacement' WHERE id='stg_q_01'")
        with self.assertRaisesRegex(RuntimeError, "conflict|conflit"):
            self.publish()
        self.assertEqual(before, self.scalar("SELECT enunciado FROM questions WHERE id='stg_q_01'"))
        self.assertEqual(1, self.scalar("SELECT COUNT(*) FROM event_store"))

    def test_concurrent_replays_have_one_receipt(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: self.publish(), range(2)))
        self.assertEqual(results[0], results[1])
        self.assertEqual(1, self.scalar("SELECT COUNT(*) FROM event_store"))
        self.assertEqual(1, self.scalar("SELECT COUNT(*) FROM questions"))

    def test_backup_names_do_not_collide(self):
        first = create_physical_backup(self.operational_db, self.backup_dir)
        second = create_physical_backup(self.operational_db, self.backup_dir)
        self.assertNotEqual(first, second)

    def test_materials_from_another_file_are_not_published(self):
        with closing(sqlite3.connect(self.staging_db)) as connection, connection:
            connection.execute("INSERT INTO staging_files(id,rel_path,filename,file_size_bytes,sha256,total_pages) VALUES('f2','other.pdf','other.pdf',0,'synthetic',1)")
            connection.execute("INSERT INTO staging_documents(id,file_id,doc_role,page_start,page_end) VALUES('d2','f2','PROVA',1,1)")
            connection.execute("INSERT INTO staging_questions(id,document_id,numero_original,statement,options_json,status) VALUES('q2','d2',1,'Other synthetic','[]','SOURCE_VERIFIED')")
            connection.execute("INSERT INTO staging_support_materials(id,document_id,tipo,conteudo_texto) VALUES('m2','d2','TEXTO','Other file only')")
            connection.execute("INSERT INTO staging_question_support_materials(question_id,material_id) VALUES('q2','m2')")
        self.publish()
        self.assertEqual(0, self.scalar("SELECT COUNT(*) FROM support_materials"))
        self.assertEqual(0, self.scalar("SELECT COUNT(*) FROM question_support_materials"))

    def test_audit_failure_rolls_back_questions(self):
        with closing(sqlite3.connect(self.operational_db)) as connection, connection:
            connection.execute("CREATE TRIGGER fail_import BEFORE INSERT ON event_store BEGIN SELECT RAISE(ABORT,'synthetic injected failure'); END")
        with self.assertRaises(sqlite3.DatabaseError):
            self.publish()
        self.assertEqual(0, self.scalar("SELECT COUNT(*) FROM questions"))
        self.assertEqual(0, self.scalar("SELECT COUNT(*) FROM event_store"))

    def test_changed_material_cannot_rewrite_published_evidence(self):
        with closing(sqlite3.connect(self.staging_db)) as connection, connection:
            doc=connection.execute("SELECT document_id FROM staging_questions WHERE id='stg_q_01'").fetchone()[0]
            connection.execute("INSERT INTO staging_support_materials(id,document_id,tipo,conteudo_texto) VALUES('m1',?,'TEXTO','Original evidence')",(doc,))
            connection.execute("INSERT INTO staging_question_support_materials(question_id,material_id) VALUES('stg_q_01','m1')")
        self.publish()
        with closing(sqlite3.connect(self.staging_db)) as connection, connection:
            connection.execute("UPDATE staging_support_materials SET conteudo_texto='Replacement' WHERE id='m1'")
        with self.assertRaisesRegex(RuntimeError,'conflict'):
            self.publish()
        self.assertEqual('Original evidence',self.scalar("SELECT conteudo_texto FROM support_materials WHERE id='m1'"))
        self.assertEqual(1,self.scalar("SELECT COUNT(*) FROM event_store"))


if __name__ == "__main__":
    unittest.main()
