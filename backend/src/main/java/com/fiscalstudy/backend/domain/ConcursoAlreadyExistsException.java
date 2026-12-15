package com.fiscalstudy.backend.domain;

/** Creation must never replace a contest or silently reuse its curriculum/history. */
public class ConcursoAlreadyExistsException extends RuntimeException {
    public ConcursoAlreadyExistsException() {
        super("Já existe um concurso com esse identificador. Edite o concurso existente ou escolha outro identificador.");
    }
}
