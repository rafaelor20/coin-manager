# Implementar cache persistente e suporte offline no frontend

## Objetivo

Implementar TanStack Query no frontend do Coin Manager para permitir que a aplicação continue exibindo dados previamente carregados mesmo quando houver perda temporária de conexão com o backend.

A implementação deve proporcionar uma experiência resiliente a falhas de conectividade, preservando os dados disponíveis localmente e retomando a comunicação com a API automaticamente quando a conexão for restabelecida.

## 1. Análise inicial

Antes de implementar qualquer alteração:

1. Analise a arquitetura atual do diretório `front-end`.
2. Identifique a estrutura de componentes, páginas, hooks, serviços e contextos.
3. Identifique todas as operações realizadas pelo Axios e os endpoints utilizados.
4. Identifique quais dados são utilizados nas principais funcionalidades:
   - Dashboard.
   - Receitas.
   - Despesas.
   - Contas e saldos.
   - Categorias.
   - Transações.
   - Dívidas e demais funcionalidades existentes.
5. Verifique como funciona atualmente a autenticação e o gerenciamento de sessão.
6. Identifique os pontos de entrada da aplicação e os locais apropriados para configurar o TanStack Query.

Não presuma que todos os recursos listados existem exatamente com esses nomes. Utilize a implementação real como referência.

## 2. Dependências e compatibilidade

Implementar utilizando:

- `@tanstack/react-query` para gerenciamento de cache e requisições.
- `@tanstack/react-query-persist-client` para persistência do cache.
- IndexedDB como armazenamento persistente local, evitando depender exclusivamente de localStorage.

Atenção à compatibilidade:

- O projeto utiliza React 17 e Create React App.
- Avalie a compatibilidade das versões antes de instalar as dependências.
- Priorize TanStack Query v4 caso seja necessário preservar React 17.
- Não atualize React, React Router ou outras dependências principais sem justificativa técnica.

## 3. Configuração centralizada

Criar uma configuração centralizada do TanStack Query.

Implementar:

- QueryClient.
- QueryClientProvider.
- Configuração de staleTime e gcTime/cacheTime conforme a versão utilizada.
- Estratégias de retry para falhas temporárias de conexão.
- Persistência e restauração do cache utilizando IndexedDB.
- Exclusão de dados expirados.
- Estratégia para evitar requisições desnecessárias ao backend.

A configuração deve ser integrada ao ponto de entrada existente da aplicação, preservando os providers e contextos já utilizados.

## 4. Persistência local

O cache deve continuar disponível mesmo quando:

- O usuário atualizar a página.
- O navegador fechar e abrir novamente.
- A conexão com o backend for perdida.
- O backend estiver temporariamente indisponível.

Requisitos:

1. Persistir as queries relevantes no IndexedDB.
2. Restaurar o cache durante a inicialização da aplicação.
3. Evitar que a interface fique bloqueada aguardando uma conexão com o backend quando já existem dados locais disponíveis.
4. Definir uma política de expiração adequada.
5. Evitar persistir informações sensíveis desnecessárias.
6. Isolar os dados por usuário autenticado, impedindo que um usuário acesse dados armazenados de outra sessão.

O cache deve ser tratado como uma cópia local dos dados do servidor, não como substituto permanente do backend.

## 5. Funcionamento offline

Implementar detecção de conectividade utilizando os eventos:

- `online`
- `offline`

A aplicação deve:

- Identificar quando o navegador perde conexão.
- Identificar quando a conexão retorna.
- Continuar apresentando os últimos dados disponíveis.
- Evitar tentativas excessivas de comunicação durante a indisponibilidade.
- Retomar automaticamente as consultas quando a conectividade retornar.
- Atualizar os dados em cache após a recuperação da conexão.

Importante: `navigator.onLine` não garante que o backend esteja acessível. Considere também falhas reais nas requisições HTTP.

## 6. Integração com Axios

Integrar o TanStack Query à camada de serviços existente.

Requisitos:

- Preservar a configuração atual do Axios.
- Aproveitar os serviços e endpoints existentes.
- Substituir gradualmente o gerenciamento manual de estados de carregamento e dados pelas queries.
- Utilizar query keys consistentes e organizadas.
- Garantir invalidação de cache após operações de criação, atualização e exclusão.
- Evitar duplicação de chamadas HTTP.

Não reescrever toda a camada de API sem necessidade.

## 7. Interface e experiência do usuário

Implementar indicadores discretos de conectividade.

Comportamento esperado:

**Online:**
- Consultas e atualizações funcionam normalmente.
- Dados em cache são atualizados conforme a política de atualização.

**Offline:**
- Exibir os dados disponíveis no cache.
- Apresentar um indicador visual informando que a aplicação está offline.
- Não exibir erros de conexão como se os dados tivessem sido perdidos.
- Caso uma informação nunca tenha sido carregada, apresentar um estado apropriado informando sua indisponibilidade.

**Reconexão:**
- Informar discretamente que a conexão foi restabelecida.
- Atualizar os dados em segundo plano.
- Manter a interface utilizável durante a atualização.

Preservar integralmente o design system e os componentes visuais existentes.

## 8. Operações de escrita

Não considerar que o cache de queries, por si só, implementa suporte offline para operações de escrita.

Inicialmente, priorizar a disponibilidade offline para leitura.

Avaliar a possibilidade de implementar uma fila local de operações pendentes para criação, atualização e exclusão, somente se a arquitetura do backend permitir uma sincronização segura.

Caso seja implementada:

- Persistir operações pendentes no IndexedDB.
- Executar a sincronização após o restabelecimento da conexão.
- Evitar operações duplicadas.
- Tratar conflitos entre dados locais e remotos.
- Garantir idempotência quando suportada pelo backend.
- Informar ao usuário quais operações estão pendentes ou falharam.

Não simular sucesso de operações que ainda não foram confirmadas pelo servidor.

## 9. Testes automatizados

Adotar desenvolvimento orientado a testes.

Antes de implementar cada funcionalidade:

1. Identificar os comportamentos esperados.
2. Criar testes automatizados para esses comportamentos.
3. Implementar a funcionalidade necessária.
4. Executar os testes.
5. Corrigir eventuais regressões.

Cobrir, no mínimo:

- Inicialização do QueryClient.
- Persistência do cache.
- Restauração dos dados após recarregar a aplicação.
- Funcionamento sem conexão com o backend.
- Detecção de perda de conectividade.
- Recuperação da conexão.
- Atualização automática das queries.
- Isolamento de cache entre usuários.
- Invalidação de cache após mutações.
- Tratamento de erros e dados indisponíveis.

Utilizar as ferramentas de testes já existentes no projeto sempre que possível.

## 10. Restrições de implementação

- Respeitar a arquitetura existente.
- Não modificar o backend sem necessidade comprovada.
- Não remover funcionalidades existentes.
- Não duplicar serviços ou componentes.
- Não introduzir dependências desnecessárias.
- Não substituir componentes visuais existentes sem justificativa.
- Preservar a compatibilidade com o ambiente Docker atual.
- Seguir as convenções de código já estabelecidas.

## 11. Critérios de aceitação

A implementação será considerada concluída quando:

1. O frontend utilizar TanStack Query para gerenciamento das consultas implementadas.
2. Os dados relevantes forem persistidos no IndexedDB.
3. A aplicação conseguir restaurar os dados após uma atualização da página sem conexão com o backend.
4. As telas apresentarem os últimos dados disponíveis durante uma indisponibilidade.
5. A interface identificar corretamente a perda e a recuperação da conectividade.
6. As consultas forem atualizadas automaticamente após a reconexão.
7. O cache for isolado entre usuários.
8. As operações existentes continuarem funcionando normalmente quando online.
9. Os testes automatizados forem aprovados.
10. O build de produção for concluído sem erros.

## 12. Entrega

Ao finalizar:

- Apresente um resumo da arquitetura implementada.
- Liste as dependências adicionadas e suas versões.
- Identifique os arquivos criados e modificados.
- Explique como funciona a persistência local.
- Documente as limitações do funcionamento offline.
- Informe os testes executados e seus resultados.
- Registre eventuais funcionalidades que ficaram pendentes.

Implemente de forma incremental, priorizando uma solução simples, sustentável e compatível com a arquitetura atual do Coin Manager.