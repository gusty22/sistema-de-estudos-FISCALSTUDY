package com.fiscalstudy.backend.domain;

/** A concurrent write must not reuse a topic identifier from another curriculum. */
public class TopicScopeConflictException extends RuntimeException {
    public TopicScopeConflictException() {
        super("O identificador do tópico já pertence a outro currículo.");
    }
}
