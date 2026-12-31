# Arquitetura do Git Scraper

Este documento descreve a arquitetura atual do projeto em visao de componentes, fluxo de dados e decisoes tecnicas.

## 1. Objetivo arquitetural

- Executar busca e scraping de precos sem backend dedicado.
- Persistir historico em JSON no proprio repositorio.
- Publicar visualizacao estatica via GitHub Pages.
- Permitir cadastro/gestao de intencoes de compra por GitHub Issue.

## 2. Visao de componentes

### 2.1 Camada de entrada

- Catalogo de intencoes: `data/products.json`.
- Entrada por UI web (`docs/manage.html`) que abre issue no GitHub com payload.
- Workflow de ingestao processa issue e atualiza catalogo.

O formulário compartilhado em `docs/editor.js` interpreta frases e links com `docs/product.js`. O catálogo permite `original_url` com endereço HTTPS de produto. A validação de domínio, caminho e identificador é repetida pelo schema no servidor. Parâmetros e fragmentos são removidos. O anúncio original é acompanhado em paralelo à pesquisa por nome nas lojas habilitadas.

### 2.2 Camada de orquestracao

- Entrypoint: `src/scrape.js`.
- Responsabilidades:
  - ler intencoes ativas;
  - disparar coleta concorrente com controle de pool;
  - consolidar resultados e falhas;
  - persistir snapshots e manifestos.

### 2.3 Busca e coleta

`src/engines/engine_search.js` usa Chromium com Playwright. O pool processa vários produtos, com uma fila serial por loja. O modo experimental Lightpanda usa um contexto e uma tarefa por vez.

`src/search/store_search.js` testa a descrição completa, uma consulta abreviada e, quando aplicável, a família com atributos essenciais. Para na primeira consulta com oferta exata. Um bloqueio ou HTTP 403, 429 ou 503 interrompe a fila da loja até a próxima execução. Outras lojas continuam.

Nas farmácias, `src/search/pharmacy.js` consulta a primeira página do catálogo público VTEX, com até 25 produtos por busca e sem seguir redirecionamentos. O coletor compartilha o resultado de consultas idênticas na mesma loja e execução. O ranking aplica as regras de cada cadastro separadamente. A loja precisa ser a vendedora padrão, com estoque confirmado e um único SKU cujo título coincida com o do produto. O endereço de compra deve pertencer à loja.

`src/search/details.js` lê o anúncio original e até dois detalhes de candidatos por loja e produto. Valida cada redirecionamento, aceita somente a mesma loja e o mesmo identificador e extrai dados do HTML sem executar scripts nessas consultas. `src/search/recommendations.js` separa até três alternativas com atributos compatíveis. O campo `similar` fica nos resultados ou nas falhas e preserva a distinção entre alternativa e oferta exata.

### 2.4 Camada de extracao e normalizacao

- Extracao de ofertas de busca: `src/search/store_adapters.js`.
- Ranking e filtros: `src/search/ranking.js`.
- Normalizacao de atributos e preco unitario: `src/search/unit.js`.
- Parsing/normalizacao monetaria: `src/utils/price_parse.js`.
- Classificacao de falhas: `src/utils/failure.js`.

As regras sao genericas:

- `required_terms` e `required_attributes` sao restricoes obrigatorias.
- `preferred_terms` e `preferred_attributes` influenciam prioridade, mas nao eliminam oferta.
- `excluded_terms` elimina oferta.
- `unit_rule` troca a ordenacao de preco total para preco por unidade/base.

### 2.5 Camada de persistencia

- IO e paths: `src/io/storage.js`, `src/io/paths.js`, `src/io/products.js`.
- Saidas:
  - `data/latest.json`
  - `data/runs/*.json`
  - `data/errors/*.json`
  - `data/runs/index.json`
- Espelho para dashboard estatico:
  - `docs/data/latest.json`
  - `docs/data/runs/*.json`
  - `docs/data/errors/*.json`
  - `docs/data/products.json`

### 2.6 Camada de apresentacao

- Dashboard estatico em `docs/index.html` + `docs/app.js`.
- Tela de gestao em `docs/manage.html` + `docs/manage.js`.

## 3. Fluxos principais

## 3.1 Fluxo A - Scrape diario

1. GitHub Action agenda execucao (`scrape.yml`).
2. `src/scrape.js` carrega intencoes ativas.
3. Cada intencao e pesquisada nas lojas configuradas.
4. Ofertas sao extraidas, normalizadas e ranqueadas.
5. Arquivos de `data/` e `docs/data/` sao atualizados.
6. Workflow commita as mudancas.

## 3.2 Gestão via Issue

1. A interface gera uma Issue com os parâmetros do cadastro, da edição ou do lote. O dono confirma no GitHub.
2. O workflow verifica IDs de repositório, proprietário, autor e iniciador. `.github/scripts/catalog_access.mjs` lê a Issue aberta, confere a identidade da conta que disparou a execução e consulta o último editor via GraphQL. Uma edição alheia ou versão divergente interrompe a operação. O reprocessamento manual também exige o dono.
3. `ingest_issue.mjs` valida todas as operações antes da gravação, preserva IDs nas edições e atualiza o catálogo e o espelho. Antes do envio o workflow reconfere a versão e verifica a igualdade dos arquivos.
4. A automação comenta o resultado e fecha a Issue em caso de sucesso ou duplicidade. O site público não recebe credenciais de escrita.

## 4. Visão de preços

`docs/dashboard-model.js` classifica observações novas, reaproveitadas e suspeitas. `docs/shop.js` monta os cartões e os detalhes. A mediana de referência exige pelo menos três dias com preço válido nos 30 dias anteriores. `docs/coverage.js` mede os resultados das coletas agendadas da versão 2. Um mesmo produto conta no máximo uma vez por data em cada indicador.

O painel lê inicialmente até 31 dias corridos para calcular a referência e reutiliza arquivos em memória ao ampliar o período. O gráfico de uma intenção usa reais ou o preço por unidade. Os agrupamentos de categorias e do catálogo usam base 100.
