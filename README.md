# Git Scraper

Monitor pessoal de preços no GitHub Pages. O catálogo, as metas e o histórico são públicos. O workflow de cadastro aceita alterações somente da conta **Matheus-Sanchez**.

## Acompanhar um produto

1. Em **Ofertas**, clique em **Adicionar**. Experimente `Fralda Pampers G até R$ 1,20 por unidade` ou cole o endereço HTTPS de um anúncio. Caso a URL só contenha um código, informe também o nome para a pesquisa.
2. Confira os dados sugeridos pelo formulário. Você pode corrigir categoria, preço desejado, unidade, marca, modelo, características e lojas. Use **Outro produto** para montar um lote.
3. Selecione **Confirmar no GitHub**, revise o pedido e publique a Issue com a conta proprietária. O formulário prepara os dados automaticamente. A primeira pesquisa ocorre na próxima coleta diária.
4. Em **Gestão**, use **Pausar** para suspender a coleta sem perder o cadastro ou o histórico. Editar, reativar e remover também exigem confirmação no GitHub.

O formulário interpreta texto no navegador. Aceita URLs de produtos da Amazon Brasil, KaBuM, Mercado Livre e Magalu. Remove parâmetros e fragmentos. O anúncio original é verificado quando a loja está habilitada. Na Amazon, um resultado aceito com o mesmo ASIN já identifica o anúncio. Na KaBuM, quando a página do produto fornece um preço, ele vale para todas as ocorrências daquele código na mesma coleta. O coletor também pesquisa nas demais lojas selecionadas.

Para fraldas e lenços umedecidos, **Ajustar busca e lojas** permite selecionar a Drogaria São Paulo, as Drogarias Pacheco e a Drogaria Venancio. A pesquisa usa o nome do produto. As farmácias participam depois da validação diária de cada loja. O preço é o do catálogo público, sem CEP, frete, clube de descontos ou vendedores parceiros. Confira o valor final no site da loja.

## Ler os resultados

- **Ofertas** destaca metas atingidas e quedas. O percentual compara o preço atual com a mediana dos 30 dias anteriores, exigindo três ou mais observações válidas. Comparações por unidade usam a mesma base da meta.
- **Ver detalhes** mostra mínimo, mediana, máximo, meta, gráfico e links das lojas com ofertas verificadas. O histórico oferece períodos de 7, 30 e 90 dias e a série completa. As visões gerais usam índice base 100 para comparar variações. O painel verifica saltos de preço na unidade escolhida. Se a quantidade gravada divergir do título do pacote, o preço fica sinalizado e fora da referência.
- **Similares** exibe até três alternativas quando há evidência de compatibilidade. Elas informam diferenças e, havendo uma cotação exata comparável, a economia. Se uma busca falhar, o coletor também verifica a compatibilidade das ofertas encontradas para outros produtos nas lojas selecionadas durante a mesma execução. Os similares ficam fora da série de preços, das metas e da contagem de sucessos exatos.
- **Meus produtos** mostra as origens e o estado dos valores. O último preço reaproveitado após uma falha continua identificado como histórico. Em promoções como “leve 60, pague 57”, a comparação por unidade usa as 60 unidades entregues.
- **Diagnósticos** reúne falhas, resultados por loja e as metas de 80% de cobertura exata e 90% incluindo similares. Se uma loja bloquear ou limitar o acesso, o painel indica quantos produtos ficaram sem consulta naquela fila. A medição considera as últimas 14 coletas diárias da versão 2, uma por data. Execuções manuais, dados antigos e preços reaproveitados não geram acertos.

## Executar localmente

Use Node.js 22 ou superior e npm. Para abrir o painel com o histórico salvo, execute os comandos abaixo na raiz e acesse [o painel local](http://localhost:5500/).

```bash
npm ci
npx playwright install chromium
npm run test:ci
npm run test:dashboard:e2e
npx http-server docs -p 5500 -a 127.0.0.1
```

A configuração local opcional fica em `.env`. Consulte `.env.example`. Chromium é o padrão. `SEARCH_ENGINE=lightpanda` executa o modo experimental em série via `LIGHTPANDA_CDP_URL`. Guarde credenciais de proxy em `PROXY_URL` no ambiente ou no GitHub Secrets.

| Comando | Efeito |
| --- | --- |
| `npm run test:ci` | Verifica lint, catálogo, testes unitários, fixtures, integração, histórico, espelho e cobertura de código |
| `npm run test:dashboard:e2e` | Valida o painel e o formulário com Chromium sob o subdiretório do Pages |
| `npm run smoke:real` | Testa casos reais em `.cache/smoke-real`, isolados do histórico publicado |
| `npm run report:coverage` | Calcula a cobertura das pesquisas agendadas, sem gravar arquivos |
| `npm run scrape` | Executa uma coleta real e grava dados em `data/` e `docs/data/` |
| `npm run test:data` | Valida arquivos históricos, manifesto e igualdade dos espelhos |

## Automação

- `ci.yml` verifica o código, os dados e a interface em pushes e pull requests.
- `scrape.yml` roda diariamente às 09h17 UTC. Amazon e KaBuM são as lojas padrão. O workflow verifica as três últimas execuções agendadas da validação antes de habilitar cada loja candidata. Publica também o diagnóstico de coletas sem preço novo.
- `smoke_real.yml` verifica Amazon, KaBuM, Mercado Livre, Magalu e as três farmácias às 10h47 UTC. As lojas são avaliadas separadamente. Cada farmácia precisa confirmar a fralda Pampers Confort Sec G e os lenços Huggies Rosto e Corpo, com preço por unidade. A ativação exige fixtures aprovadas e três execuções agendadas consecutivas com oferta direta e variante correta. Se faltar uma evidência, a loja permanece desativada. O parâmetro manual `store_ids` permite testar adaptadores sem promovê-los.
- `ingest_issue.yml` processa abertura e edição de Issues do proprietário no repositório original. Também permite reprocessamento manual com `issue_numbers` ou, em branco, todas as Issues de catálogo abertas do proprietário. O fluxo confere autor, último editor, iniciador e versão atual antes de enviar mudanças. A credencial de escrita fica no Actions. O controle de quem pode enviar commits diretamente depende das permissões do repositório.

## Dados e documentação

`data/products.json` guarda o catálogo. `data/latest.json` contém as melhores ofertas, alternativas e erros da coleta. O manifesto `data/runs/index.json` referencia as execuções imutáveis e os detalhes em `data/errors/`. Os arquivos em `docs/data/` espelham os dados para o site.

Consulte a [arquitetura](docs/arquitetura.md), a [matriz de suporte](docs/matriz-suporte.md) e a [estratégia de testes](docs/testes-software.md).
