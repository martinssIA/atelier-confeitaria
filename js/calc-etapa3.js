import { diferencaDiasISO, dataHojeLocalISO } from "./calc-etapa1.js";

export function calcularNecessidadeIngredientesPedido({
  itensPedido = [],
  receitasMap = new Map(),
  ingredientesMap = new Map()
}) {
  const consolidado = new Map();
  const ignoradosPereciveis = [];

  for (const itemPed of itensPedido) {
    const rec = receitasMap.get(itemPed.receitaId);
    if (!rec) continue;

    const pesoPedido = Number(itemPed.pesoKg) || 0;
    const rendBruto = Number(rec.rendimentoBrutoKg) || 1;
    const perdaRec = Number(rec.perdaReceitaPct) || 0;
    const rendLiquido = rendBruto * (1 - perdaRec / 100);

    if (pesoPedido <= 0 || rendLiquido <= 0) continue;

    const fatorProporcao = pesoPedido / rendLiquido;

    for (const ingRec of rec.itens || []) {
      const ingEstoque = ingredientesMap.get(ingRec.ingredienteId);
      const qtdNecessaria = (Number(ingRec.quantidade) || 0) * fatorProporcao;
      if (qtdNecessaria <= 0) continue;

      if (ingEstoque && ingEstoque.controlarEstoque === false) {
        ignoradosPereciveis.push({
          ingredienteId: ingRec.ingredienteId,
          nome: ingEstoque.nome,
          quantidadeEstimada: qtdNecessaria,
          unidadeBase: ingEstoque.unidadeBase
        });
        continue;
      }

      const atual = consolidado.get(ingRec.ingredienteId) || {
        ingredienteId: ingRec.ingredienteId,
        nome: ingEstoque?.nome || ingRec.nome,
        unidadeBase: ingEstoque?.unidadeBase || ingRec.unidadeBase,
        quantidadeNecessaria: 0
      };
      atual.quantidadeNecessaria += qtdNecessaria;
      consolidado.set(ingRec.ingredienteId, atual);
    }

    for (const avulso of rec.itensAvulsos || []) {
      ignoradosPereciveis.push({
        nome: avulso.nome,
        valorEstimado: (Number(avulso.valorTotal) || 0) * fatorProporcao
      });
    }
  }

  return {
    necessidades: Array.from(consolidado.values()),
    ignoradosPereciveis
  };
}

export function prepararBaixaEstoquePedido({
  pedido,
  necessidades = [],
  ingredientesMap = new Map()
}) {
  if (pedido.estoqueBaixado) {
    throw new Error("O estoque deste pedido já foi baixado anteriormente.");
  }

  const faltantes = [];
  const itensBaixados = [];

  for (const nec of necessidades) {
    const ing = ingredientesMap.get(nec.ingredienteId);
    if (!ing || ing.controlarEstoque === false) continue;

    const estoqueAtual = Number(ing.estoqueAtual) || 0;
    const qtdNecessaria = Number(nec.quantidadeNecessaria) || 0;

    if (estoqueAtual < qtdNecessaria) {
      faltantes.push({
        ingredienteId: ing.id,
        nome: ing.nome,
        unidadeBase: ing.unidadeBase,
        necessario: qtdNecessaria,
        disponivel: estoqueAtual,
        falta: qtdNecessaria - estoqueAtual
      });
    }

    const quantidadeEfetivaBaixada = Math.min(estoqueAtual, qtdNecessaria);
    const novoEstoque = Math.max(0, estoqueAtual - qtdNecessaria);

    itensBaixados.push({
      ingredienteId: ing.id,
      nome: ing.nome,
      unidadeBase: ing.unidadeBase,
      quantidadePlanejada: qtdNecessaria,
      quantidadeBaixada: quantidadeEfetivaBaixada,
      novoEstoque
    });
  }

  return {
    temFalta: faltantes.length > 0,
    faltantes,
    itensBaixados
  };
}

export function prepararEstornoEstoquePedido({
  pedido,
  ingredientesMap = new Map()
}) {
  if (!pedido.estoqueBaixado) {
    throw new Error("Este pedido não possui baixa de estoque para estornar.");
  }
  if (pedido.estoqueEstornado) {
    throw new Error("O estoque deste pedido já foi estornado.");
  }

  const devolucoes = [];
  for (const item of pedido.itensBaixados || []) {
    const ing = ingredientesMap.get(item.ingredienteId);
    if (!ing) continue;
    const estoqueAtual = Number(ing.estoqueAtual) || 0;
    const qtdDevolver = Number(item.quantidadeBaixada) || 0;
    devolucoes.push({
      ingredienteId: ing.id,
      nome: ing.nome,
      unidadeBase: ing.unidadeBase,
      quantidadeDevolvida: qtdDevolver,
      novoEstoque: estoqueAtual + qtdDevolver
    });
  }

  return devolucoes;
}

export function avaliarAlertasEntregas(
  pedidos = [],
  hojeISO = dataHojeLocalISO(),
  diasAvisoEntrega = 2
) {
  const statusAtivos = new Set(["orcamento", "confirmado", "pronto"]);
  const alertas = [];

  for (const ped of pedidos) {
    if (!statusAtivos.has(ped.status) || !ped.dataEntrega) continue;
    const dias = diferencaDiasISO(ped.dataEntrega, hojeISO);
    if (dias === null) continue;

    const hora = ped.horaEntrega ? ` às ${ped.horaEntrega}` : "";
    const prefixo = `${ped.clienteNome || "Cliente"}${hora}`;

    if (dias < 0) {
      alertas.push({
        pedidoId: ped.id,
        tipo: "entrega_atrasada",
        nivel: "critico",
        mensagem: `Entrega atrasada (${prefixo})`
      });
    } else if (dias === 0) {
      alertas.push({
        pedidoId: ped.id,
        tipo: "entrega_hoje",
        nivel: "critico",
        mensagem: `Entrega HOJE (${prefixo})`
      });
    } else if (dias <= diasAvisoEntrega) {
      alertas.push({
        pedidoId: ped.id,
        tipo: "entrega_proxima",
        nivel: "aviso",
        mensagem: `Entrega em ${dias} dia(s) (${prefixo})`
      });
    }
  }

  return alertas;
}

export function gerarCSVPedidos(pedidos = []) {
  const cab = [
    "Data Entrega", "Hora", "Cliente", "Status", "Pagamento",
    "Valor Total (R$)", "Estoque Baixado", "Estornado", "Itens"
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const num = (n) => Number(n || 0).toFixed(2).replace(".", ",");

  const linhas = pedidos.map((p) =>
    [
      esc(p.dataEntrega || ""),
      esc(p.horaEntrega || ""),
      esc(p.clienteNome || ""),
      esc(p.status),
      esc(p.formaPagamento === "cartao" ? "Cartão" : "PIX/Dinheiro"),
      num(p.valorTotal),
      esc(p.estoqueBaixado ? "Sim" : "Não"),
      esc(p.estoqueEstornado ? "Sim" : "Não"),
      esc((p.itens || []).map((i) => `${i.receitaNome} (${i.pesoKg}kg)`).join(" | "))
    ].join(";")
  );

  return "\uFEFF" + [cab.join(";"), ...linhas].join("\n");
}
