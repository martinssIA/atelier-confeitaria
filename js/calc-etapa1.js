export function calcularCustosIngrediente({
  precoEmbalagem,
  tamanhoEmbalagem,
  perdaPadraoPct = 0
}) {
  const preco = Number(precoEmbalagem);
  const tamanho = Number(tamanhoEmbalagem);
  const perda = Number(perdaPadraoPct);

  if (!Number.isFinite(preco) || preco < 0) throw new Error("Preço da embalagem inválido.");
  if (!Number.isFinite(tamanho) || tamanho <= 0) throw new Error("Tamanho da embalagem deve ser maior que zero.");
  if (!Number.isFinite(perda) || perda < 0 || perda >= 100) throw new Error("Perda (%) deve estar entre 0 e 99,9.");

  const custoBrutoUnitario = preco / tamanho;
  const fatorAproveitamento = 1 - perda / 100;
  const custoEfetivoUnitario = custoBrutoUnitario / fatorAproveitamento;

  return { custoBrutoUnitario, custoEfetivoUnitario, fatorAproveitamento };
}

export function converterQuantidadeEntrada({
  modoQuantidade = "embalagens",
  valorInformado,
  tamanhoEmbalagem
}) {
  const valor = Number(valorInformado);
  const tamanho = Number(tamanhoEmbalagem);

  if (!Number.isFinite(valor) || valor <= 0) throw new Error("A quantidade informada deve ser maior que zero.");
  if (!Number.isFinite(tamanho) || tamanho <= 0) throw new Error("Tamanho da embalagem inválido.");

  if (modoQuantidade === "embalagens") return valor * tamanho;
  if (modoQuantidade === "base") return valor;
  throw new Error("Modo de quantidade inválido.");
}

export function calcularEntradaManual({
  estoqueAtual = 0,
  custoBrutoAtual = 0,
  tamanhoEmbalagem,
  perdaPadraoPct = 0,
  quantidadeEntradaBase,
  valorTotalPago = null,
  modoPreco = "ultimo"
}) {
  const estAtual = Number(estoqueAtual) || 0;
  const qtdEntrada = Number(quantidadeEntradaBase);
  const tamanho = Number(tamanhoEmbalagem);

  if (!Number.isFinite(qtdEntrada) || qtdEntrada <= 0) throw new Error("Quantidade de entrada deve ser maior que zero.");
  if (!Number.isFinite(tamanho) || tamanho <= 0) throw new Error("Tamanho da embalagem inválido.");

  const novoEstoque = estAtual + qtdEntrada;
  let novoCustoBrutoUnitario = Number(custoBrutoAtual) || 0;

  if (valorTotalPago !== null && valorTotalPago !== "" && Number(valorTotalPago) >= 0) {
    const totalPago = Number(valorTotalPago);
    const custoUnitarioEntrada = totalPago / qtdEntrada;

    if (modoPreco === "media_ponderada" && estAtual > 0) {
      novoCustoBrutoUnitario = (estAtual * novoCustoBrutoUnitario + totalPago) / novoEstoque;
    } else {
      novoCustoBrutoUnitario = custoUnitarioEntrada;
    }
  }

  const novoPrecoEmbalagem = novoCustoBrutoUnitario * tamanho;
  const { custoEfetivoUnitario } = calcularCustosIngrediente({
    precoEmbalagem: novoPrecoEmbalagem,
    tamanhoEmbalagem: tamanho,
    perdaPadraoPct
  });

  return {
    novoEstoque,
    novoCustoBrutoUnitario,
    novoCustoEfetivoUnitario: custoEfetivoUnitario,
    novoPrecoEmbalagem
  };
}

export function calcularAjusteEstoque({
  estoqueAtual = 0,
  custoBrutoUnitario = 0,
  quantidade,
  direcao
}) {
  const estAtual = Number(estoqueAtual) || 0;
  const qtd = Number(quantidade);
  const custo = Number(custoBrutoUnitario) || 0;

  if (!Number.isFinite(qtd) || qtd <= 0) throw new Error("Quantidade do ajuste deve ser maior que zero.");
  if (direcao !== "mais" && direcao !== "menos") throw new Error("Direção do ajuste inválida.");

  const novoEstoque = direcao === "mais" ? estAtual + qtd : Math.max(0, estAtual - qtd);
  const quantidadeEfetivaAlterada = direcao === "mais" ? qtd : Math.min(estAtual, qtd);

  return {
    novoEstoque,
    quantidadeEfetivaAlterada,
    valorImpacto: quantidadeEfetivaAlterada * custo
  };
}

export function diferencaDiasISO(dataFuturaISO, dataBaseISO) {
  if (!dataFuturaISO || !dataBaseISO) return null;
  const [y1, m1, d1] = dataFuturaISO.split("-").map(Number);
  const [y2, m2, d2] = dataBaseISO.split("-").map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return null;

  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
}

export function avaliarAlertasIngrediente(
  ingrediente,
  hojeISO = dataHojeLocalISO(),
  diasAvisoValidade = 5
) {
  const alertas = [];
  const estoqueAtual = Number(ingrediente.estoqueAtual) || 0;
  const estoqueMinimo = Number(ingrediente.estoqueMinimo) || 0;

  if (ingrediente.controlarEstoque !== false) {
    if (estoqueAtual <= 0) {
      alertas.push({ tipo: "estoque_zerado", nivel: "critico", mensagem: "Estoque zerado" });
    } else if (estoqueMinimo > 0 && estoqueAtual <= estoqueMinimo) {
      alertas.push({
        tipo: "estoque_baixo",
        nivel: "aviso",
        mensagem: `Estoque baixo (${estoqueAtual} ${ingrediente.unidadeBase} / mín. ${estoqueMinimo})`
      });
    }
  }

  if (ingrediente.validade) {
    const dias = diferencaDiasISO(ingrediente.validade, hojeISO);
    if (dias !== null) {
      if (dias < 0) alertas.push({ tipo: "vencido", nivel: "critico", mensagem: `Vencido há ${Math.abs(dias)} dia(s)` });
      else if (dias === 0) alertas.push({ tipo: "vence_hoje", nivel: "critico", mensagem: "Vence hoje" });
      else if (dias <= diasAvisoValidade) alertas.push({ tipo: "proximo_vencimento", nivel: "aviso", mensagem: `Vence em ${dias} dia(s)` });
    }
  }

  return alertas;
}

export function dataHojeLocalISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function gerarCSVIngredientes(ingredientes) {
  const cabecalho = [
    "Nome", "Categoria", "Controla Estoque", "Unidade", "Embalagem",
    "Preco Embalagem (R$)", "Perda (%)", "Custo Bruto/Unid (R$)",
    "Custo Efetivo/Unid (R$)", "Estoque Atual", "Estoque Minimo", "Validade"
  ];
  const escapar = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const numBR = (n, dec = 2) => Number(n || 0).toFixed(dec).replace(".", ",");

  const linhas = ingredientes.map((i) =>
    [
      escapar(i.nome),
      escapar(i.categoria || ""),
      escapar(i.controlarEstoque === false ? "Não (Perecível)" : "Sim"),
      escapar(i.unidadeBase),
      numBR(i.tamanhoEmbalagem, 2),
      numBR(i.precoEmbalagem, 2),
      numBR(i.perdaPadraoPct, 1),
      numBR(i.custoBrutoUnitario, 4),
      numBR(i.custoEfetivoUnitario, 4),
      numBR(i.estoqueAtual, 2),
      numBR(i.estoqueMinimo, 2),
      escapar(i.validade || "")
    ].join(";")
  );

  return "\uFEFF" + [cabecalho.join(";"), ...linhas].join("\n");
}
