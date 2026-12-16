# Etapa 5 — Concorrência e Consistência (Transações e Integridade)

> **Adaptação ao domínio do `coin-manager`:** Os exemplos genéricos do roteiro (*"dois usuários tentando reservar a mesma viagem"*) foram mapeados diretamente para as operações críticas concorrentes do `coin-manager`: **pagamento simultâneo da mesma dívida (`POST /debts/payment/:debtId`)**, **recebimento simultâneo do mesmo crédito (`POST /credits/payment/:creditId`)** e **requisições duplicadas/retries**.
>
> **Regra respeitada:** Nenhum arquivo do código atual foi modificado. Primeiro reproduzimos empiricamente as condições de corrida contra o backend original; em seguida validamos em banco e no gateway experimental (Redis) as soluções de locking, atomicidade, deadlock e idempotência, apresentando o plano completo de correção para o código.

## 1. Reprodução Empírica de Falhas de Integridade no Backend Original

### Por que o código atual falha?
Em `back-end/src/services/debt-service/index.ts` (linhas 63–93) e `credit-service/index.ts` (linhas 55–80):
1. **Read-Modify-Write sem lock e sem transação (`prisma.$transaction`):** lê `debt.amount` em memória (`const newAmount = debt.amount - amount;`), depois executa `UPDATE Debt SET amount = newAmount` fora de transação.
2. **Não verifica `debt.paid === true`:** mesmo uma dívida já paga pode ser paga infinitas vezes!
3. **`UPDATE Debt` e `INSERT Transaction` são operações separadas:** falha parcial deixa a dívida paga sem transação registrada (ou vice-versa).
4. **Sem suporte a `Idempotency-Key`:** qualquer retry de rede ou clique duplo duplica pagamentos e transações.

### Resultados Reais dos Ataques de Concorrência (10 requisições simultâneas via k6)

| Experimento (Backend Original Sem Modificações) | Cenário (10 VUs simultâneos) | Resultado Esperado | Resultado REAL Observado no PostgreSQL | Violação de Integridade Comprovada |
|---|---|---|---|---|
| **Race #1: Pagamento Parcial de Dívida** (`Debt #40073`) | 10× `$100` em dívida de `$1.000` | `amount = 0`, `paid = true`, 10 txs (`-$1.000`) | **`amount = 500`, `paid = false`**, 10 txs (`-$1.000`) | **5 LOST UPDATES!** Usuário pagou `$1.000`, mas continua devendo `$500`! |
| **Race #2: Pagamento Total de Dívida** (`Debt #40074`) | 10× `$500` em dívida de `$500` | **1** tx (`-$500`), 9 rejeitadas (`409`) | **`10` transações criadas (`-$5.000`)** | **10× DOUBLE DEBIT!** Dívida de `$500` debitada 10 vezes (`-$5.000`)! |
| **Race #3: Pagamento Total de Crédito** (`Credit #40077`) | 10× `$500` em crédito de `$500` | **1** tx (`+$500`), 9 rejeitadas (`409`) | **`10` transações criadas (`+$5.000`)** | **10× DOUBLE CREDIT!** Crédito de `$500` creditado 10 vezes (`+$5.000`)! |

---

## 2. Comparação Experimental de Estratégias de Locking, Deadlocks e Idempotência

### 2.1 Testes de Integridade Executados (10 Workers Simultâneos)

| Estratégia Validada | Cenário (10 simultâneos) | `amount` Final | `paid` Final | Transações Criadas | Total Registrado | Integridade |
|---|---|---:|---|---:|---:|---|
| **Original (Sem Lock / Sem TX)** | 10× `$100` em `$1.000` | `500` | `false` | 10 | `-$1.000` | **FALHOU (5 lost updates)** |
| **Original (Sem Lock / Sem TX)** | 10× `$500` em `$500` | `500` | `true` | **10** | **`-$5.000`** | **FALHOU (10× double pay)** |
| **Lock Pessimista (`SELECT ... FOR UPDATE`)** | 10× `$100` em `$1.000` (`Debt #40076`) | **`0`** | **`true`** | **10** | **`-$1.000`** | **100% ÍNTEGRO (0 lost updates)** |
| **Update Condicional Atômico (`UPDATE ... WHERE paid = false AND amount >= $1`)** | 10× `$500` em `$500` (`Debt #40077`) | **`0`** | **`true`** | **1** | **`-$500`** | **100% ÍNTEGRO (0 double pay)** |
| **Redis `Idempotency-Key` (Gateway Experimental)** | 10× `$500` c/ mesma chave `idem-debt-pay-001` (`Debt #40075`) | `500` | **`true`** | **1** (`1` upstream + `9` replays!) | **`-$500`** | **100% ÍNTEGRO (0 duplicações)** |

### 2.2 Reprodução Empírica de Deadlock e Prevenção
Executamos duas transações concorrentes adquirindo `FOR UPDATE` em ordem invertida (`Tx1: Debt #40076 -> #40077`, `Tx2: Debt #40077 -> #40076`):
```text
ERROR:  deadlock detected
DETAIL:  Process 6018 waits for ShareLock on transaction 6441; blocked by process 6019.
Process 6019 waits for ShareLock on transaction 6440; blocked by process 6018.
CONTEXT:  while locking tuple (455,60) in relation "Debt"
```
- **Prevenção obrigatória:** Sempre adquirir locks em **ordem determinística por chave primária (`ORDER BY id ASC`)**, manter transações curtas (sem I/O externo), e configurar retry automático com backoff para códigos SQLSTATE `40P01` (deadlock) e `40001` (serialization failure).

### 2.3 Trade-offs entre Estratégias de Locking

| Estratégia | Mecanismo | Vantagens | Desvantagens | Melhor Uso no `coin-manager` |
|---|---|---|---|---|
| **Pessimista (`SELECT ... FOR UPDATE`)** | Bloqueia a linha até `COMMIT` | Simples de raciocinar; garante serialização em alta contenção na mesma linha | Pode gerar espera de locks e deadlocks em múltiplas linhas | Pagamentos parciais sequenciais com regras complexas sobre o saldo da dívida |
| **Atômico Condicional / Otimista (`UPDATE ... WHERE paid = false AND amount >= $1` ou `version`)** | Valida condição e atualiza em 1 única instrução SQL | **Zero round-trips extras**, menor contenção de lock, imune a lost update | Exige tratar `count === 0` como conflito (`409`) | **Recomendado para `debtPayment` e `creditPayment`!** |
| **`SERIALIZABLE` Isolation** | SSI do PostgreSQL | Máxima garantia formal sem locks manuais | Taxa elevada de aborts `40001` sob contenção; requer loop de retry obrigatório | Operações contábeis multi-tabela complexas |
| **`Idempotency-Key` (Redis + Tabela DB)** | Dedup por chave única do cliente | Protege contra retries de rede, duplo clique e timeouts | Não protege dois clientes distintos sem a mesma chave (complementar ao lock de banco!) | **Obrigatório em TODOS os endpoints `POST` financeiros** |

---

## 3. Plano Completo de Solução para Concorrência (Exige Modificação de Código)

> **Por que não pôde ser aplicado integralmente sem modificar código:** Embora o gateway experimental com Redis `Idempotency-Key` tenha bloqueado 100% dos retries com a mesma chave (9 replays, 1 chamada upstream), **duas requisições concorrentes com chaves diferentes** (ex.: dois dispositivos/abas do mesmo usuário) ainda atingem `debtService.debtPayment` simultaneamente e sofrem lost update/double pay se a lógica dentro do serviço não for transacional e atômica.

```mermaid
sequenceDiagram
    participant Client
    participant Gateway as Idempotency Middleware (Redis/DB)
    participant Service as DebtService ($transaction)
    participant PG as PostgreSQL (Constraints + Row Lock)

    Client->>Gateway: POST /debts/payment/42 (Idempotency-Key: uuid)
    Gateway->>Gateway: SET idem:key NX EX 30 (lock)
    alt Chave já concluída
        Gateway-->>Client: 200 OK (Resposta cacheada, X-Idempotency-Replayed: true)
    else Nova operação
        Gateway->>Service: Encaminha requisição
        Service->>PG: BEGIN TRANSACTION
        Service->>PG: UPDATE "Debt" SET amount = GREATEST(0, amount - $amt), paid = (amount <= $amt) WHERE id=$id AND userId=$uid AND paid=false RETURNING *
        alt 0 linhas afetadas
            Service->>PG: ROLLBACK
            Service-->>Client: 409 Conflict (Dívida já paga ou inexistente)
        else 1 linha atualizada
            Service->>PG: INSERT INTO "Transaction" (...)
            Service->>PG: COMMIT
            Gateway->>Gateway: Salva resposta em idem:key:resp
            Service-->>Client: 200 OK { Debt, Transaction }
        end
    end
```

### Passos de Implementação Recomendados no Projeto (Backlog)
1. **Envolver `debtPayment` e `creditPayment` em `prisma.$transaction`** usando `UPDATE` condicional atômico (ou `SELECT ... FOR UPDATE` + verificação `if (debt.paid) throw conflictError()`) + `INSERT Transaction` na mesma transação ACID.
2. **Adicionar Constraints de Integridade no PostgreSQL (`schema.prisma` + migration SQL):**
   - `CHECK (amount >= 0)` em `"Debt"` e `"Credit"` (impede saldo negativo mesmo em caso de bug na aplicação).
   - Coluna `version Int @default(0)` (opcional para Optimistic Concurrency Control) e tabela `IdempotencyKey (key String, userId Int, status Int, response Json, createdAt DateTime, @@id([userId, key]))`.
3. **Middleware de `Idempotency-Key`** nativo no Express (Redis para fast-path + fallback/persistência na tabela `IdempotencyKey` dentro da mesma `$transaction`).
4. **Suíte de testes automatizados de concorrência (`Promise.all` com 10 pagamentos simultâneos)** em `back-end/tests/integration/` validando `tx_count === 1` em pagamento total e `amount === 0` em pagamentos parciais.
