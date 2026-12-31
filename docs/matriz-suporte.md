# Matriz de suporte

Esta matriz define quais lojas estao oficialmente suportadas para busca, qual o nivel de validacao atual e o criterio minimo para considerar que a loja "esta funcionando".

## Niveis

- `dedicated_validated`: adapter de busca dedicado, regressao por fixture e smoke real de release; a loja participa das buscas regulares
- `backlog_unvalidated`: adapter e caso de smoke conhecidos, mas a loja permanece fora das buscas regulares ate cumprir o criterio de promocao

## Lojas

| Loja | Dominios | Nivel | CI deterministico | Busca regular | Smoke agendado | Criterio atual |
| --- | --- | --- | --- | --- | --- | --- |
| Amazon | `amazon.com.br`, `amazon.com` | `dedicated_validated` | Sim | Sim | Sim | Fixtures verdes + ao menos 1 sucesso real direto e correto antes da publicacao |
| KaBuM | `kabum.com.br` | `dedicated_validated` | Sim | Sim | Sim | Fixtures verdes + ao menos 1 sucesso real direto e correto antes da publicacao |
| Mercado Livre | `mercadolivre.com.br` | `backlog_unvalidated` | Sim | Condicional | Sim | Fixtures verdes + 3 smokes agendados consecutivos, diretos e corretos |
| Magalu | `magazineluiza.com.br`, `magalu.com` | `backlog_unvalidated` | Sim | Condicional | Sim | Fixtures verdes + 3 smokes agendados consecutivos, diretos e corretos |
| Drogaria São Paulo | `drogariasaopaulo.com.br` | `backlog_unvalidated` | Sim | Fraldas e lenços, condicional | Sim | Dois casos aprovados em cada uma das 3 últimas validações agendadas |
| Drogarias Pacheco | `drogariaspacheco.com.br` | `backlog_unvalidated` | Sim | Fraldas e lenços, condicional | Sim | Dois casos aprovados em cada uma das 3 últimas validações agendadas |
| Drogaria Venancio | `drogariavenancio.com.br` | `backlog_unvalidated` | Sim | Fraldas e lenços, condicional | Sim | Dois casos aprovados em cada uma das 3 últimas validações agendadas |
| Shopee | `shopee.com.br` | `backlog_unvalidated` | Sim | Não | Não | Apenas diagnóstico manual |
| Pichau | `pichau.com.br` | `backlog_unvalidated` | Sim | Não | Não | Apenas diagnóstico manual |
| Petz | `petz.com.br` | `backlog_unvalidated` | Sim | Não | Não | Apenas diagnóstico manual |

## Regras de aceite por loja

Uma loja em `dedicated_validated` so pode ser considerada saudavel quando:

- possui `buildSearchUrl`, `extractSearchResults` e `classifySearchFailure`
- passa na regressao deterministica por fixture de busca
- persiste resultado sem quebrar schema, manifesto ou historico
- no smoke real, produz ao menos um item com `status: "ok"` e `engine_used != "carry_forward"`

Um item `carried_forward` e util para continuidade de dados, mas nao prova saude atual da loja. O smoke tambem precisa aceitar a oferta e confirmar a identidade e a variante esperadas.

Uma loja em `backlog_unvalidated` nao participa das buscas regulares. Para promocao, ela deve possuir fixture deterministica especifica e completar tres execucoes agendadas consecutivas com sucesso direto, oferta aceita e identidade/variante corretas; execucao manual ou `carried_forward` nao conta para a sequencia.

## Casos fixos de smoke

- Amazon: Echo Pop
- KaBuM: ASUS TUF B760 DDR5
- Mercado Livre: Logitech K835
- Magalu: Acer Aspire GO 15 i7/512GB
- Shopee: HyperX Cloud Stinger 2 preto
- Pichau: ASUS TUF B760 DDR5
- Petz: Pampers Confort Sec G

Cada farmácia tem dois casos fixos, Pampers Confort Sec G e Huggies Rosto e Corpo. O teste exige preço e quantidade de unidades confirmados nos dois casos. As farmácias consultam o catálogo VTEX pelo contexto de requisições do Playwright.

O agendamento inclui Amazon, KaBuM, Mercado Livre, Magalu e as três farmácias. As demais lojas ficam disponíveis para diagnóstico manual com `store_ids`.

`scripts/validated_stores.mjs` lê os relatórios das três últimas execuções agendadas na branch principal. O resultado é independente por loja. Mercado Livre, Magalu e as três farmácias podem ser habilitados dinamicamente além das lojas padrão. Falta de artefato, caso diferente, falha de identidade ou cobertura incompleta suspendem a ativação. O catálogo mantém as preferências de loja anteriores.
