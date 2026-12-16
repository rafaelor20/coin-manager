Regra: implemente as tasks sem modificar o código atual do projeto, se for impossível realizar a task sem modificações no código, explique no relatório

Etapa 1 — Estabelecer baseline
Prioridade máxima

Observabilidade e metodologia

Objetivo: descobrir como o sistema se comporta antes de qualquer otimização.

Investigações:
- Qual a capacidade máxima de requisições por segundo?
- Em qual quantidade de usuários a latência começa a crescer?
- Qual endpoint apresenta maior p95 e p99?
- O gargalo está no Node.js, PostgreSQL, Nginx ou infraestrutura?
- A máquina que executa o k6 também está limitando o teste?
Experimentos:
- Executar smoke, baseline e stress.
- Registrar CPU e memória de cada container.
- Registrar conexões ativas e consultas do PostgreSQL.
- Repetir os testes para verificar consistência.
Entrega: relatório de baseline com gráficos, métricas e limitações encontradas.

Etapa 2 — Engenharia de banco de dados

PostgreSQL e Prisma

Investigações:
- Consultas N+1.
- Índices ausentes ou inadequados.
- Consultas com alto tempo de execução.
- Contenção de locks.
- Pool de conexões.
- Transações longas.
Experimentos:
- Comparar consultas com e sem índices.
- Investigar EXPLAIN (ANALYZE, BUFFERS).
- Medir impacto de diferentes tamanhos de pool.
- Investigar pg_stat_activity e pg_stat_statements.
Entrega: relatório com diagnóstico de banco de dados e otimizações comprovadas.

Etapa 3 — Node.js e concorrência

Runtime e processamento

Investigações:
- Event Loop bloqueado.
- Operações síncronas.
- Consumo excessivo de memória.
- Garbage Collection.
- Serialização de respostas grandes.
- Operações CPU-bound.
Experimentos:
- Comparar processamento síncrono e assíncrono.
- Medir Event Loop Delay.
- Criar profiling de CPU.
- Avaliar Worker Threads quando houver justificativa.
Entrega: relatório com análise de CPU, memória e concorrência do backend.

Etapa 4 — Cache e redução de consultas

Redis e estratégias de cache

Investigações:
- Quais endpoints repetem consultas idênticas?
- Quais dados podem ser armazenados temporariamente?
- Qual o impacto de cache hit e cache miss?
- Como evitar dados desatualizados?
Experimentos:
- PostgreSQL sem cache (possíveis impactos com implementação do redis).
- Cache-aside.
- TTL e invalidação.
- Cache stampede.
- Medição de hit ratio.
Entrega: implementação experimental de cache e relatório de impacto.

Etapa 5 — Concorrência e consistência

Transações e integridade

Investigações:
- Dois usuários tentando reservar a mesma viagem.
- Requisições duplicadas.
- Condições de corrida.
- Deadlocks.
- Idempotência.
Experimentos:
- Enviar requisições simultâneas para confirmar a mesma viagem.
- Comparar estratégias de locking.
- Testar transações e constraints.
- Implementar idempotency keys.
Entrega: plano para solução para concorrência com testes que comprovem a integridade (se necessário).

Etapa 6 — Escalabilidade horizontal (pule esta etapa, será utilizada apenas quando kubernetes for implementado)

Arquitetura distribuída

Investigações:
- Uma instância versus múltiplas instâncias.
- Capacidade de conexão ao PostgreSQL.
- Estado mantido em memória.
- Balanceamento de carga.
- Limitações de recursos compartilhados.
Experimentos:
- 1, 2 e 3 réplicas do backend.
- Comparar throughput e latência.
- Investigar o impacto do pool agregado.
- Testar limites de CPU e memória.
Entrega: benchmark de escalabilidade horizontal.

Etapa 7 — Resiliência

Falhas e recuperação

Investigações:
- PostgreSQL indisponível.
- Serviços externos lentos.
- Timeouts.
- Falhas parciais.
- Reinicialização de containers.
Experimentos:
- Introduzir latência artificial.
- Simular indisponibilidade do banco.
- Testar timeout e retry com backoff.
- Implementar circuit breaker onde necessário.
Entrega: relatório de resiliência e recuperação.

Etapa 8 — Benchmark final

Engenharia de performance

Comparar:
- Arquitetura original.
- Arquitetura otimizada.
- Capacidade máxima.
- Custo de recursos.
- Latência p50, p95 e p99.
- Taxa de erros.
- Throughput.
Entrega: estudo de caso completo, com resultados antes/depois.