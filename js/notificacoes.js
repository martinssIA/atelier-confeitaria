import { avaliarAlertasIngrediente, dataHojeLocalISO, diferencaDiasISO } from "./calc-etapa1.js";

export const CONFIG_NOTIF_PADRAO = {
  validadeAtivo: true,
  estoqueAtivo: true,
  entregasAtivo: true,
  diasAvisoValidade: 5,
  diasAvisoEntrega: 2,
  minutosAntesHoraEntrega: 120
};

export function montarPacoteNotificacoes({
  ingredientes = [],
  pedidos = [],
  configNotif = CONFIG_NOTIF_PADRAO,
  agora = new Date(),
  jaDisparadas = {}
}) {
  const cfg = { ...CONFIG_NOTIF_PADRAO, ...configNotif };
  const hojeISO = dataHojeLocalISO(agora);
  const todas = [];

  if (cfg.validadeAtivo) {
    const itensValidade = [];
    let temCriticoVal = false;

    for (const ing of ingredientes) {
      const alertas = avaliarAlertasIngrediente(ing, hojeISO, cfg.diasAvisoValidade);
      const valAlertas = alertas.filter((a) =>
        ["vencido", "vence_hoje", "proximo_vencimento"].includes(a.tipo)
      );
      if (valAlertas.length > 0) {
        if (valAlertas.some((a) => a.nivel === "critico")) temCriticoVal = true;
        itensValidade.push(`${ing.nome} (${valAlertas[0].mensagem})`);
      }
    }

    if (itensValidade.length > 0) {
      const chaveUnica = `validade-${hojeISO}-${itensValidade.length}`;
      todas.push({
        chaveUnica,
        categoria: "validade",
        nivel: temCriticoVal ? "critico" : "aviso",
        titulo: temCriticoVal
          ? `⚠️ Atenção à Validade (${itensValidade.length} item/ns)`
          : `📅 Validade Próxima (${itensValidade.length} item/ns)`,
        corpo: itensValidade.slice(0, 3).join(" • ") + (itensValidade.length > 3 ? "..." : ""),
        tag: `atelier-validade-${hojeISO}`,
        vibrate: [150, 80, 150],
        requireInteraction: temCriticoVal,
        abaDestino: "ingredientes",
        filtroDestino: "validade",
        jaEnviada: Boolean(jaDisparadas[chaveUnica])
      });
    }
  }

  if (cfg.estoqueAtivo) {
    for (const ing of ingredientes) {
      if (ing.controlarEstoque === false) continue;

      const alertas = avaliarAlertasIngrediente(ing, hojeISO, cfg.diasAvisoValidade);
      const estAlerta = alertas.find((a) =>
        ["estoque_zerado", "estoque_baixo"].includes(a.tipo)
      );
      if (!estAlerta) continue;

      const ehZerado = estAlerta.tipo === "estoque_zerado";
      const chaveUnica = `${estAlerta.tipo}-${ing.id}-${hojeISO}`;

      todas.push({
        chaveUnica,
        categoria: "estoque",
        nivel: ehZerado ? "critico" : "aviso",
        titulo: ehZerado ? `🚨 Estoque Zerado: ${ing.nome}` : `📦 Estoque Baixo: ${ing.nome}`,
        corpo: ehZerado
          ? `Saldo zerado. Necessário repor antes da próxima produção.`
          : `Restam ${ing.estoqueAtual} ${ing.unidadeBase} (mínimo: ${ing.estoqueMinimo} ${ing.unidadeBase}).`,
        tag: `atelier-estoque-${ing.id}`,
        vibrate: ehZerado ? [220, 90, 220] : [120, 60, 120],
        requireInteraction: ehZerado,
        abaDestino: "ingredientes",
        filtroDestino: "baixo",
        jaEnviada: Boolean(jaDisparadas[chaveUnica])
      });
    }
  }

  if (cfg.entregasAtivo) {
    const statusAtivos = new Set(["orcamento", "confirmado", "pronto"]);

    for (const ped of pedidos) {
      if (!statusAtivos.has(ped.status) || !ped.dataEntrega) continue;
      const dias = diferencaDiasISO(ped.dataEntrega, hojeISO);
      if (dias === null) continue;

      const itensTxt = (ped.itens || [])
        .map((i) => `${i.receitaNome} (${i.pesoKg}kg)`)
        .join(", ");

      let diffMinutosHoje = null;
      if (dias === 0 && ped.horaEntrega) {
        const [y, m, d] = ped.dataEntrega.split("-").map(Number);
        const [hh, mm] = ped.horaEntrega.split(":").map(Number);
        const dtEntrega = new Date(y, m - 1, d, hh, mm, 0, 0);
        diffMinutosHoje = Math.round((dtEntrega.getTime() - agora.getTime()) / 60000);
      }

      if (dias < 0 || (dias === 0 && diffMinutosHoje !== null && diffMinutosHoje < 0)) {
        const chaveUnica = `entrega-atrasada-${ped.id}-${hojeISO}`;
        todas.push({
          chaveUnica,
          categoria: "entrega",
          nivel: "critico",
          titulo: `⏰ Entrega em Atraso: ${ped.clienteNome}`,
          corpo: `${itensTxt || "Pedido"} • Previsto: ${ped.dataEntrega.split("-").reverse().join("/")} ${ped.horaEntrega || ""}`,
          tag: `atelier-entrega-${ped.id}`,
          vibrate: [250, 100, 250, 100, 300],
          requireInteraction: true,
          abaDestino: "pedidos",
          filtroDestino: "todos",
          jaEnviada: Boolean(jaDisparadas[chaveUnica])
        });
      } else if (
        dias === 0 &&
        diffMinutosHoje !== null &&
        diffMinutosHoje >= 0 &&
        diffMinutosHoje <= cfg.minutosAntesHoraEntrega
      ) {
        const chaveUnica = `entrega-iminente-${ped.id}-${hojeISO}`;
        todas.push({
          chaveUnica,
          categoria: "entrega",
          nivel: "critico",
          titulo: `🎂 Entrega em ${diffMinutosHoje} min (${ped.horaEntrega})!`,
          corpo: `${ped.clienteNome} • ${itensTxt}`,
          tag: `atelier-entrega-iminente-${ped.id}`,
          vibrate: [250, 100, 250, 100, 300],
          requireInteraction: true,
          abaDestino: "pedidos",
          filtroDestino: "todos",
          jaEnviada: Boolean(jaDisparadas[chaveUnica])
        });
      } else if (dias === 0) {
        const chaveUnica = `entrega-hoje-${ped.id}-${hojeISO}`;
        todas.push({
          chaveUnica,
          categoria: "entrega",
          nivel: "critico",
          titulo: `🚚 Entrega HOJE${ped.horaEntrega ? ` às ${ped.horaEntrega}` : ""}: ${ped.clienteNome}`,
          corpo: itensTxt || "Confira os detalhes do pedido.",
          tag: `atelier-entrega-${ped.id}`,
          vibrate: [200, 80, 200],
          requireInteraction: true,
          abaDestino: "pedidos",
          filtroDestino: "todos",
          jaEnviada: Boolean(jaDisparadas[chaveUnica])
        });
      } else if (dias > 0 && dias <= cfg.diasAvisoEntrega) {
        const chaveUnica = `entrega-prox-${ped.id}-${hojeISO}`;
        todas.push({
          chaveUnica,
          categoria: "entrega",
          nivel: "aviso",
          titulo: `🗓️ Entrega em ${dias} dia(s): ${ped.clienteNome}`,
          corpo: `${ped.dataEntrega.split("-").reverse().join("/")} ${ped.horaEntrega || ""} • ${itensTxt}`,
          tag: `atelier-entrega-${ped.id}`,
          vibrate: [120, 60, 120],
          requireInteraction: false,
          abaDestino: "pedidos",
          filtroDestino: "todos",
          jaEnviada: Boolean(jaDisparadas[chaveUnica])
        });
      }
    }
  }

  return todas;
}

const STORAGE_DISPARADAS = "atelier_notif_disparadas";
const STORAGE_CONFIG = "atelier_notif_config";

export function lerConfigNotificacoes() {
  try {
    return { ...CONFIG_NOTIF_PADRAO, ...JSON.parse(localStorage.getItem(STORAGE_CONFIG) || "{}") };
  } catch {
    return { ...CONFIG_NOTIF_PADRAO };
  }
}

export function salvarConfigNotificacoes(cfg) {
  localStorage.setItem(STORAGE_CONFIG, JSON.stringify({ ...CONFIG_NOTIF_PADRAO, ...cfg }));
}

export function lerChavesDisparadas() {
  try {
    const dados = JSON.parse(localStorage.getItem(STORAGE_DISPARADAS) || "{}");
    const limite = Date.now() - 3 * 86400000;
    const limpo = {};
    for (const [k, ts] of Object.entries(dados)) {
      if (Number(ts) >= limite) limpo[k] = ts;
    }
    return limpo;
  } catch {
    return {};
  }
}

export async function dispararNotificacoesNoAparelho(listaNotificacoes = []) {
  if (!("Notification" in window) || Notification.permission !== "granted") return 0;

  const reg = await navigator.serviceWorker?.ready;
  const disparadas = lerChavesDisparadas();
  let enviadas = 0;

  for (const n of listaNotificacoes) {
    if (n.jaEnviada) continue;

    const opcoes = {
      body: n.corpo,
      tag: n.tag,
      vibrate: n.vibrate,
      requireInteraction: n.requireInteraction,
      data: { aba: n.abaDestino, filtro: n.filtroDestino }
    };

    if (reg && typeof reg.showNotification === "function") {
      await reg.showNotification(n.titulo, opcoes);
    } else {
      new Notification(n.titulo, opcoes);
    }

    disparadas[n.chaveUnica] = Date.now();
    enviadas++;
  }

  localStorage.setItem(STORAGE_DISPARADAS, JSON.stringify(disparadas));
  return enviadas;
}
