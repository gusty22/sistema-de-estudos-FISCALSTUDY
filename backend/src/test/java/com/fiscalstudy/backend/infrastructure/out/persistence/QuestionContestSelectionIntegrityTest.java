package com.fiscalstudy.backend.infrastructure.out.persistence;

import com.fiscalstudy.backend.infrastructure.config.SchemaMigration;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import static org.junit.jupiter.api.Assertions.*;

class QuestionContestSelectionIntegrityTest {
    SingleConnectionDataSource source;
    JdbcTemplate jdbc;
    QuestionRepositoryImpl repository;
    @BeforeEach void setup() throws Exception {
        source=new SingleConnectionDataSource("jdbc:sqlite::memory:",true);
        try(var connection=source.getConnection()) { SchemaMigration.migrate(connection); }
        jdbc=new JdbcTemplate(source);
        repository=new QuestionRepositoryImpl(jdbc);
        for(String id:new String[]{"a","b"}) {
            jdbc.update("INSERT INTO concursos(id,nome,orgao,cargo,status) VALUES(?,?,'Synthetic tribunal','Oficial','ACTIVE')",id,"Synthetic "+id);
            jdbc.update("INSERT INTO editais(id,concurso_id,titulo,versao,tipo) VALUES(?,?,?,'1','ORIGINAL')","e-"+id,id,"Synthetic");
            jdbc.update("INSERT INTO edital_topicos(id,edital_id,concurso_id,disciplina,assunto) VALUES(?,?,?,'Math','Addition')","t-"+id,"e-"+id,id);
        }
        jdbc.update("INSERT INTO questions(id,enunciado,options_json,correct_option,gabarito_status,disciplina,orgao,cargo,status) VALUES('q','Synthetic question','[\"A) One\",\"B) Two\",\"C) Three\",\"D) Four\"]','B','DEFINITIVO','Math','Synthetic tribunal','Oficial','VALIDADA')");
        link("original","t-a","CONFIRMED");
    }
    void link(String id,String topic,String status) {
        jdbc.update("INSERT INTO question_topic_classifications(id,question_id,topic_id,status,confidence,origin,reviewer,evidence,created_at) VALUES(?,'q',?,?,1,'HUMAN','SYNTHETIC_FIXTURE','Synthetic scope regression','2026-12-15T12:00:00Z')",id,topic,status);
    }
    @AfterEach void close() { source.destroy(); }
    @Test void sameDisciplineEmployerAndRoleCannotLeakQuestionsIntoAnotherContest() {
        assertEquals(1,repository.findQuestionBatch(null,"a",null,null,true,10).size());
        assertTrue(repository.findQuestionBatch(null,"b",null,null,true,10).isEmpty());
        assertTrue(repository.findNextAvailableQuestion(null,"b",null,null,true).isEmpty());
    }
    @Test void latestRejectedLinkRemovesSelectionAndAnExplicitOtherContestLinkAllowsIt() {
        link("rejected","t-a","REJECTED");
        assertTrue(repository.findQuestionBatch(null,"a",null,null,true,10).isEmpty());
        link("other","t-b","CONFIRMED");
        assertEquals(1,repository.findQuestionBatch(null,"b",null,null,true,10).size());
    }
    @Test void unknownContestCannotMatchQuestionMetadataAsFallback() {
        assertTrue(repository.findQuestionBatch(null,"Synthetic",null,null,true,10).isEmpty());
    }
    @Test void displayedContestCountsUseConfirmedCurrentLinks() {
        var contests=new ConcursoRepositoryImpl(jdbc);
        assertEquals(1,contests.countAvailableQuestions("a"));
        assertEquals(0,contests.countAvailableQuestions("b"));
        link("rejected","t-a","REJECTED");
        assertEquals(0,contests.countAvailableQuestions("a"));
    }
    @Test void explicitlySharedQuestionIsAvailableOnceInEachAuthorizedContest() {
        link("shared","t-b","CONFIRMED");
        assertEquals(1,repository.findQuestionBatch(null,"a",null,null,true,10).size());
        assertEquals(1,repository.findQuestionBatch(null,"b",null,null,true,10).size());
        var contests=new ConcursoRepositoryImpl(jdbc);
        assertEquals(1,contests.countAvailableQuestions("a"));
        assertEquals(1,contests.countAvailableQuestions("b"));
    }
    @Test void unclassifiedQuestionIsNotAdmittedByMatchingMetadata() {
        jdbc.update("INSERT INTO questions(id,enunciado,options_json,correct_option,gabarito_status,disciplina,orgao,cargo,status) SELECT 'unclassified',enunciado,options_json,correct_option,gabarito_status,disciplina,orgao,cargo,status FROM questions WHERE id='q'");
        assertEquals(java.util.List.of("q"),repository.findQuestionBatch(null,"a",null,null,true,10).stream().map(com.fiscalstudy.backend.domain.Question::getId).toList());
        assertEquals(1,new ConcursoRepositoryImpl(jdbc).countAvailableQuestions("a"));
    }
}
