import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, getDocs
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { FIREBASE_CONFIG, ALLOWED_EMAILS, DIAS_AVISO_VALIDADE, MODO_ATUALIZACAO_PRECO_PADRAO } from "./config.js";
import {
  calcularCustosIngrediente, calcularEntradaManual, calcularAjusteEstoque,
  converterQuantidadeEntrada, avaliarAlertasIngrediente, dataHojeLocalISO, gerarCSVIngredientes
} from "./calc-etapa1.js";
import { inicializarEtapa2 } from "./etapa2.js";
import { inicializarEtapa3 } from "./etapa3.js";
import { inicializarEtapa4 } from "./etapa4.js";
import { inicializarEtapa5 } from "./etapa5.js";
import { inicializarCalendario } from "./calendario.js";
import {
  montarPacoteNotificacoes, lerConfigNotificacoes, salvarConfigNotificacoes,
  lerChavesDisparadas, dispararNotificacoesNoAparelho
} from "./notificacoes.js";

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(console.warn);
}

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

const colIngredientes = collection(db, "ingredientes");
const colMovimentacoes = collection(db, "movimentacoes_estoque");

let usuarioAtual = null;
let ingredientes = [];
let ingredienteMovAtual = null;
let unsubIngredientes = null;
let etapa2 = null;
let etapa3 = null;
let etapa4 = null;
let etapa5 = null;
let calendario = null;

const loginScreen = document.getElementById("login-screen");
const appShell = document.getElementById("app-shell");
const loginErro = document.getElementById("login-erro");
const userEmailEl = document.getElementById("user-email");

const escapeHtml = (str) =>
  String(str ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const moeda = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const moedaUnit = (v, unid) =>
  `${Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 4, maximumFractionDigits: 4 })}/${unid}`;

export function atualizarIcones() {
  if (window.lucide) window.lucide.createIcons();
}

const pwaInstallEl = document.getElementById("pwa-install");
const btnInstalar = document.getElementById("btn-instalar-app");
if (!window.matchMedia("(display-mode: standalone)").matches && btnInstalar && pwaInstallEl) {
  btnInstalar.classList.remove("oculto");
  btnInstalar.addEventListener("click", () => {
    if (typeof pwaInstallEl.showDialog === "function") pwaInstallEl.showDialog(true);
  });
}

function emailPermitido(email) {
  if (!email) return false;
  const normalizado = email.trim().toLowerCase();
  if (!normalizado.endsWith("@gmail.com")) return false;
  if (ALLOWED_EMAILS.length === 0) return true;
  return ALLOWED_EMAILS.map((e) => e.toLowerCase()).includes(normalizado);
}

document.getElementById("btn-login-google").addEventListener("click", async () => {
  loginErro.classList.add("oculto");
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/cancelled-popup-request") {
      await signInWithRedirect(auth, provider);
    } else {
      loginErro.textContent = "Erro ao entrar com Google: " + err.message;
      loginErro.classList.remove("oculto");
    }
  }
});

getRedirectResult(auth).catch((err) => {
  loginErro.textContent = "Erro no retorno do login: " + err.message;
  loginErro.classList.remove("oculto");
});

document.getElementById("btn-sair").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  if (unsubIngredientes) {
    unsubIngredientes();
    unsubIngredientes = null;
  }

  if (!user) {
    usuarioAtual = null;
    appShell.classList.add("oculto");
    loginScreen.classList.remove("oculto");
    return;
  }

  if (!emailPermitido(user.email)) {
    await signOut(auth);
    loginErro.textContent = `Acesso negado: o e-mail ${user.email} não está autorizado.`;
    loginErro.classList.remove("oculto");
    return;
  }

  usuarioAtual = user;
  userEmailEl.textContent = user.email;
  loginScreen.classList.add("oculto");
  appShell.classList.remove("oculto");

  if (!etapa2) {
    etapa2 = inicializarEtapa2({ db, getUsuarioAtual: () => usuarioAtual, getIngredientes: () => ingredientes, moeda, escapeHtml, atualizarIcones });
    etapa4 = inicializarEtapa4({ db, getUsuarioAtual: () => usuarioAtual, getPedidos: () => (etapa3 ? etapa3.getPedidos() : []), moeda, escapeHtml, atualizarIcones });
    etapa3 = inicializarEtapa3({
      db,
      getUsuarioAtual: () => usuarioAtual,
      getIngredientes: () => ingredientes,
      getReceitasCalculadas: () => etapa2.obterReceitasCalculadas(),
      onLancarCaixa: (dados) => etapa4.lancarEntradaDePedido(dados),
      moeda,
      escapeHtml,
      atualizarIcones,
      onAlertasAtualizados: () => {
        etapa4?.recalcular();
        etapa5?.recalcular();
        calendario?.atualizarSeAberto();
        renderizarPainelAlertas();
        atualizarNotificacoes();
      }
    });
    etapa5 = inicializarEtapa5({ db, getUsuarioAtual: () => usuarioAtual, getPedidos: () => etapa3.getPedidos(), moeda, escapeHtml, atualizarIcones });
    calendario = inicializarCalendario({
      getPedidos: () => etapa3.getPedidos(),
      getIngredientes: () => ingredientes,
      moeda,
      escapeHtml,
      onAgendarPedidoNaData: (iso) => {
        navegarParaAba("pedidos");
        etapa3.abrirNovoPedidoNaData(iso);
      },
      onEditarPedido: (id) => {
        navegarParaAba("pedidos");
        etapa3.abrirEditarPedidoPorId(id);
      },
      onEditarIngrediente: (id) => {
        navegarParaAba("ingredientes");
        abrirEditarIngredientePorId(id);
      }
    });
  }

  iniciarEscutaIngredientes();
});

function iniciarEscutaIngredientes() {
  unsubIngredientes = onSnapshot(
    query(colIngredientes, orderBy("nome")),
    (snap) => {
      ingredientes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarTela();
      etapa2?.recalcular();
      calendario?.atualizarSeAberto();
      atualizarNotificacoes();
    },
    async (err) => {
      if (err.code === "permission-denied") {
        await signOut(auth);
        loginErro.textContent = "Acesso negado pelo banco de dados: este Gmail não está autorizado.";
        loginErro.classList.remove("oculto");
      }
    }
  );
}

function renderizarPainelAlertas() {
  const hoje = dataHojeLocalISO();
  const alertasEstVal = ingredientes.flatMap((ing) =>
    avaliarAlertasIngrediente(ing, hoje, DIAS_AVISO_VALIDADE).map((a) => ({ nome: ing.nome, ...a }))
  );
  const alertasEnt = etapa3 ? etapa3.getAlertasEntrega(hoje).map((a) => ({ nome: "Entrega", ...a })) : [];
  const todos = [...alertasEnt, ...alertasEstVal];

  const painel = document.getElementById("painel-alertas");
  if (todos.length > 0) {
    painel.classList.remove("oculto");
    painel.innerHTML =
      `<strong>Alertas (${todos.length})</strong>` +
      todos.slice(0, 6).map((a) => `<div class="alerta-item ${a.nivel === "critico" ? "alerta-critico" : "alerta-aviso"}">• ${escapeHtml(a.nome)}: ${escapeHtml(a.mensagem)}</div>`).join("") +
      (todos.length > 6 ? `<small>...e mais ${todos.length - 6} alerta(s).</small>` : "");
  } else {
    painel.classList.add("oculto");
  }
}

function renderizarTela() {
  const termo = document.getElementById("busca-ingrediente").value.trim().toLowerCase();
  const filtro = document.getElementById("filtro-alerta").value;
  const hoje = dataHojeLocalISO();

  renderizarPainelAlertas();

  const comAlertas = ingredientes.map((ing) => ({
    ...ing,
    alertas: avaliarAlertasIngrediente(ing, hoje, DIAS_AVISO_VALIDADE)
  }));

  const valorEstoque = comAlertas.reduce(
    (acc, i) => acc + (i.controlarEstoque === false ? 0 : (Number(i.estoqueAtual) || 0) * (Number(i.custoBrutoUnitario) || 0)),
    0
  );
  document.getElementById("resumo-estoque").innerHTML = `
    <div class="resumo-card"><strong>${comAlertas.length}</strong><span>Itens</span></div>
    <div class="resumo-card"><strong>${moeda(valorEstoque)}</strong><span>Em estoque</span></div>
    <div class="resumo-card"><strong>${comAlertas.filter((i) => i.alertas.length > 0).length}</strong><span>Com alerta</span></div>
  `;

  const filtrados = comAlertas.filter((i) => {
    const bate = !termo || i.nome.toLowerCase().includes(termo) || (i.categoria || "").toLowerCase().includes(termo);
    if (!bate) return false;
    if (filtro === "alertas") return i.alertas.length > 0;
    if (filtro === "baixo") return i.alertas.some((a) => a.tipo === "estoque_baixo" || a.tipo === "estoque_zerado");
    if (filtro === "validade") return i.alertas.some((a) => ["vencido", "vence_hoje", "proximo_vencimento"].includes(a.tipo));
    return true;
  });

  const listaEl = document.getElementById("lista-ingredientes");
  if (filtrados.length === 0) {
    listaEl.innerHTML = `<div class="card"><p>Nenhum ingrediente encontrado. Toque em <strong>+</strong> para cadastrar.</p></div>`;
    atualizarIcones();
    return;
  }

  listaEl.innerHTML = filtrados
    .map((ing) => {
      const badgePrincipal = ing.alertas[0]
        ? `<span class="badge ${ing.alertas[0].nivel === "critico" ? "badge-critico" : "badge-aviso"}">${escapeHtml(ing.alertas[0].mensagem)}</span>`
        : `<span class="badge badge-ok">${ing.controlarEstoque === false ? "Perecível" : "OK"}</span>`;

      return `
        <article class="card">
          <div class="card-topo">
            <div>
              <div class="card-titulo">${escapeHtml(ing.nome)}</div>
              <small class="subtitulo">${escapeHtml(ing.categoria || "Sem categoria")} • Emb: ${ing.tamanhoEmbalagem}${ing.unidadeBase} (${moeda(ing.precoEmbalagem)})</small>
            </div>
            ${badgePrincipal}
          </div>
          <div class="card-dados">
            <div>Estoque: <strong>${ing.controlarEstoque === false ? "Sob demanda" : `${ing.estoqueAtual} ${ing.unidadeBase}`}</strong></div>
            <div>Mínimo: <strong>${ing.controlarEstoque === false ? "-" : `${ing.estoqueMinimo} ${ing.unidadeBase}`}</strong></div>
            <div>Custo real: <strong>${moedaUnit(ing.custoEfetivoUnitario, ing.unidadeBase)}</strong></div>
            <div>Perda: <strong>${ing.perdaPadraoPct || 0}%</strong> ${ing.validade ? `• Val: ${ing.validade.split("-").reverse().join("/")}` : ""}</div>
          </div>
          <div class="card-acoes">
            <button class="btn btn-primary btn-sm" data-acao="entrada" data-id="${ing.id}">+ Entrada</button>
            <button class="btn btn-sec btn-sm" data-acao="ajuste" data-id="${ing.id}">Perda / Ajuste</button>
            <button class="btn btn-ghost btn-sm" data-acao="editar" data-id="${ing.id}">Editar</button>
            <button class="btn btn-ghost btn-sm" data-acao="historico" data-id="${ing.id}">Histórico</button>
          </div>
        </article>`;
    })
    .join("");

  atualizarIcones();
}

document.getElementById("busca-ingrediente").addEventListener("input", renderizarTela);
document.getElementById("filtro-alerta").addEventListener("change", renderizarTela);

function navegarParaAba(aba) {
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === aba));
  ["ingredientes", "receitas", "pedidos", "caixa", "frete"].forEach((nome) => {
    document.getElementById(`aba-${nome}`)?.classList.toggle("oculto", nome !== aba);
  });
  document.getElementById("btn-novo-ingrediente")?.classList.toggle("oculto", aba !== "ingredientes");
}

document.querySelectorAll(".nav-item[data-aba]").forEach((btn) => {
  btn.addEventListener("click", () => navegarParaAba(btn.dataset.aba));
});

document.querySelectorAll("[data-fechar]").forEach((btn) => {
  btn.addEventListener("click", () => document.getElementById(btn.dataset.fechar).close());
});

function atualizarPreviewCusto() {
  const preview = document.getElementById("preview-custo");
  try {
    const tamanho = document.getElementById("ing-tamanho").value;
    const preco = document.getElementById("ing-preco").value;
    const perda = document.getElementById("ing-perda").value || 0;
    const unid = document.getElementById("ing-unidade").value;
    if (!tamanho || preco === "") {
      preview.textContent = "Preencha tamanho e preço para ver o custo por unidade.";
      return;
    }
    const { custoBrutoUnitario, custoEfetivoUnitario } = calcularCustosIngrediente({
      precoEmbalagem: preco, tamanhoEmbalagem: tamanho, perdaPadraoPct: perda
    });
    preview.innerHTML = `Custo bruto: <strong>${moedaUnit(custoBrutoUnitario, unid)}</strong> | Custo efetivo (c/ perda): <strong>${moedaUnit(custoEfetivoUnitario, unid)}</strong>`;
  } catch (e) {
    preview.textContent = e.message;
  }
}

["ing-tamanho", "ing-preco", "ing-perda", "ing-unidade"].forEach((id) => {
  document.getElementById(id).addEventListener("input", atualizarPreviewCusto);
});

document.getElementById("btn-novo-ingrediente").addEventListener("click", () => {
  document.getElementById("form-ingrediente").reset();
  document.getElementById("ing-id").value = "";
  document.getElementById("ing-controlar-estoque").checked = true;
  document.getElementById("titulo-modal-ingrediente").textContent = "Novo Ingrediente";
  document.getElementById("btn-excluir-ingrediente").classList.add("oculto");
  atualizarPreviewCusto();
  document.getElementById("modal-ingrediente").showModal();
});

function abrirEditarIngredientePorId(id) {
  const ing = ingredientes.find((i) => i.id === id);
  if (!ing) return;
  document.getElementById("titulo-modal-ingrediente").textContent = "Editar Ingrediente";
  document.getElementById("ing-id").value = ing.id;
  document.getElementById("ing-nome").value = ing.nome;
  document.getElementById("ing-categoria").value = ing.categoria || "";
  document.getElementById("ing-unidade").value = ing.unidadeBase;
  document.getElementById("ing-tamanho").value = ing.tamanhoEmbalagem;
  document.getElementById("ing-preco").value = ing.precoEmbalagem;
  document.getElementById("ing-perda").value = ing.perdaPadraoPct || 0;
  document.getElementById("ing-estoque").value = ing.estoqueAtual;
  document.getElementById("ing-minimo").value = ing.estoqueMinimo;
  document.getElementById("ing-validade").value = ing.validade || "";
  document.getElementById("ing-controlar-estoque").checked = ing.controlarEstoque !== false;
  document.getElementById("btn-excluir-ingrediente").classList.remove("oculto");
  atualizarPreviewCusto();
  document.getElementById("modal-ingrediente").showModal();
}

document.getElementById("form-ingrediente").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("ing-id").value;
  const tamanhoEmbalagem = Number(document.getElementById("ing-tamanho").value);
  const precoEmbalagem = Number(document.getElementById("ing-preco").value);
  const perdaPadraoPct = Number(document.getElementById("ing-perda").value || 0);
  const { custoBrutoUnitario, custoEfetivoUnitario } = calcularCustosIngrediente({
    precoEmbalagem, tamanhoEmbalagem, perdaPadraoPct
  });

  const payload = {
    nome: document.getElementById("ing-nome").value.trim(),
    categoria: document.getElementById("ing-categoria").value.trim(),
    unidadeBase: document.getElementById("ing-unidade").value,
    tamanhoEmbalagem, precoEmbalagem, perdaPadraoPct,
    custoBrutoUnitario, custoEfetivoUnitario,
    estoqueAtual: Number(document.getElementById("ing-estoque").value || 0),
    estoqueMinimo: Number(document.getElementById("ing-minimo").value || 0),
    validade: document.getElementById("ing-validade").value || "",
    controlarEstoque: document.getElementById("ing-controlar-estoque").checked,
    atualizadoEm: new Date().toISOString(),
    atualizadoPor: usuarioAtual.email
  };

  if (id) await updateDoc(doc(db, "ingredientes", id), payload);
  else await addDoc(colIngredientes, payload);
  document.getElementById("modal-ingrediente").close();
});

document.getElementById("btn-excluir-ingrediente").addEventListener("click", async () => {
  const id = document.getElementById("ing-id").value;
  if (!id || !confirm("Deseja realmente excluir este ingrediente?")) return;
  await deleteDoc(doc(db, "ingredientes", id));
  document.getElementById("modal-ingrediente").close();
});

function atualizarPreviewMovimento() {
  const preview = document.getElementById("mov-qtd-preview");
  const tipo = document.getElementById("mov-tipo").value;
  const modo = document.getElementById("mov-modo-qtd").value;
  const labelUnid = document.getElementById("mov-unidade-label");
  if (!ingredienteMovAtual) return;

  if (tipo !== "entrada") {
    labelUnid.textContent = ingredienteMovAtual.unidadeBase;
    preview.classList.add("oculto");
    return;
  }

  labelUnid.textContent = modo === "embalagens" ? "embalagens" : ingredienteMovAtual.unidadeBase;
  const qtd = Number(document.getElementById("mov-qtd").value);
  if (!qtd || qtd <= 0) {
    preview.classList.add("oculto");
    return;
  }

  const totalBase = converterQuantidadeEntrada({
    modoQuantidade: modo, valorInformado: qtd, tamanhoEmbalagem: ingredienteMovAtual.tamanhoEmbalagem
  });
  preview.classList.remove("oculto");
  preview.innerHTML =
    modo === "embalagens"
      ? `Total no estoque: <strong>${totalBase} ${ingredienteMovAtual.unidadeBase}</strong> (${qtd} × ${ingredienteMovAtual.tamanhoEmbalagem} ${ingredienteMovAtual.unidadeBase})`
      : `Total no estoque: <strong>${totalBase} ${ingredienteMovAtual.unidadeBase}</strong>`;
}

document.getElementById("mov-modo-qtd").addEventListener("change", atualizarPreviewMovimento);
document.getElementById("mov-qtd").addEventListener("input", atualizarPreviewMovimento);

document.getElementById("lista-ingredientes").addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-acao]");
  if (!btn) return;
  const ing = ingredientes.find((i) => i.id === btn.dataset.id);
  if (!ing) return;

  if (btn.dataset.acao === "editar") {
    abrirEditarIngredientePorId(ing.id);
  } else if (btn.dataset.acao === "entrada" || btn.dataset.acao === "ajuste") {
    const tipo = btn.dataset.acao;
    ingredienteMovAtual = ing;
    document.getElementById("form-movimento").reset();
    document.getElementById("mov-ing-id").value = ing.id;
    document.getElementById("mov-tipo").value = tipo;
    document.getElementById("mov-ing-nome").textContent = `${ing.nome} (Atual: ${ing.estoqueAtual} ${ing.unidadeBase})`;
    document.getElementById("mov-modo-preco").value = MODO_ATUALIZACAO_PRECO_PADRAO;
    document.getElementById("titulo-modal-movimento").textContent = tipo === "entrada" ? "Entrada Manual" : "Perda ou Ajuste Manual";
    document.getElementById("wrap-modo-qtd").classList.toggle("oculto", tipo !== "entrada");
    document.getElementById("wrap-mov-entrada").classList.toggle("oculto", tipo !== "entrada");
    document.getElementById("wrap-mov-ajuste").classList.toggle("oculto", tipo !== "ajuste");
    atualizarPreviewMovimento();
    document.getElementById("modal-movimento").showModal();
  } else if (btn.dataset.acao === "historico") {
    document.getElementById("titulo-historico").textContent = `Histórico: ${ing.nome}`;
    const listaHist = document.getElementById("lista-historico");
    listaHist.innerHTML = "Carregando...";
    document.getElementById("modal-historico").showModal();

    const snap = await getDocs(query(colMovimentacoes, where("ingredienteId", "==", ing.id)));
    const itens = snap.docs.map((d) => d.data()).sort((a, b) => (b.criadoEm || "").localeCompare(a.criadoEm || ""));
    listaHist.innerHTML = itens.length === 0
      ? "<p>Nenhuma movimentação registrada ainda.</p>"
      : itens.map((m) => `<div class="hist-item"><strong>${m.tipo.toUpperCase()} (${m.direcao === "mais" ? "+" : "-"}${m.quantidade} ${ing.unidadeBase})</strong><div>${new Date(m.criadoEm).toLocaleString("pt-BR")} • ${escapeHtml(m.criadoPor)}</div>${m.valorTotal != null ? `<div>Valor: ${moeda(m.valorTotal)}</div>` : ""}${m.motivo ? `<div>Obs: ${escapeHtml(m.motivo)}</div>` : ""}</div>`).join("");
  }
});

document.getElementById("form-movimento").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = document.getElementById("mov-ing-id").value;
  const tipo = document.getElementById("mov-tipo").value;
  const ing = ingredientes.find((i) => i.id === id);
  if (!ing) return;

  const qtdInformada = Number(document.getElementById("mov-qtd").value);
  const motivo = document.getElementById("mov-motivo").value.trim();

  if (tipo === "entrada") {
    const modoQtd = document.getElementById("mov-modo-qtd").value;
    const qtdBase = converterQuantidadeEntrada({ modoQuantidade: modoQtd, valorInformado: qtdInformada, tamanhoEmbalagem: ing.tamanhoEmbalagem });
    const valorStr = document.getElementById("mov-valor").value;
    const valorTotalPago = valorStr === "" ? null : Number(valorStr);
    const modoPreco = document.getElementById("mov-modo-preco").value;
    const novaValidade = document.getElementById("mov-validade").value;

    const calc = calcularEntradaManual({
      estoqueAtual: ing.estoqueAtual, custoBrutoAtual: ing.custoBrutoUnitario,
      tamanhoEmbalagem: ing.tamanhoEmbalagem, perdaPadraoPct: ing.perdaPadraoPct || 0,
      quantidadeEntradaBase: qtdBase, valorTotalPago, modoPreco
    });

    await updateDoc(doc(db, "ingredientes", id), {
      estoqueAtual: calc.novoEstoque, custoBrutoUnitario: calc.novoCustoBrutoUnitario,
      custoEfetivoUnitario: calc.novoCustoEfetivoUnitario, precoEmbalagem: calc.novoPrecoEmbalagem,
      validade: novaValidade || ing.validade || "",
      atualizadoEm: new Date().toISOString(), atualizadoPor: usuarioAtual.email
    });

    await addDoc(colMovimentacoes, {
      ingredienteId: id, ingredienteNome: ing.nome, tipo: "entrada", direcao: "mais",
      quantidade: qtdBase, valorTotal: valorTotalPago, motivo,
      criadoEm: new Date().toISOString(), criadoPor: usuarioAtual.email
    });
  } else {
    const direcao = document.getElementById("mov-direcao").value;
    const calc = calcularAjusteEstoque({
      estoqueAtual: ing.estoqueAtual, custoBrutoUnitario: ing.custoBrutoUnitario,
      quantidade: qtdInformada, direcao
    });

    await updateDoc(doc(db, "ingredientes", id), {
      estoqueAtual: calc.novoEstoque, atualizadoEm: new Date().toISOString(), atualizadoPor: usuarioAtual.email
    });

    await addDoc(colMovimentacoes, {
      ingredienteId: id, ingredienteNome: ing.nome,
      tipo: direcao === "menos" ? "perda" : "ajuste", direcao,
      quantidade: calc.quantidadeEfetivaAlterada, valorTotal: calc.valorImpacto, motivo,
      criadoEm: new Date().toISOString(), criadoPor: usuarioAtual.email
    });
  }

  document.getElementById("modal-movimento").close();
});

function baixarArquivo(nome, conteudo, mime) {
  const blob = new Blob([conteudo], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

document.getElementById("btn-exportar").addEventListener("click", () => document.getElementById("modal-exportar").showModal());
document.getElementById("btn-baixar-csv").addEventListener("click", () => baixarArquivo(`ingredientes-${dataHojeLocalISO()}.csv`, gerarCSVIngredientes(ingredientes), "text/csv;charset=utf-8"));
document.getElementById("btn-baixar-csv-receitas").addEventListener("click", () => baixarArquivo(`receitas-${dataHojeLocalISO()}.csv`, etapa2.exportarCSVReceitas(), "text/csv;charset=utf-8"));
document.getElementById("btn-baixar-csv-pedidos").addEventListener("click", () => baixarArquivo(`pedidos-${dataHojeLocalISO()}.csv`, etapa3.exportarCSVPedidos(), "text/csv;charset=utf-8"));
document.getElementById("btn-baixar-csv-caixa").addEventListener("click", () => baixarArquivo(`caixa-${dataHojeLocalISO()}.csv`, etapa4.exportarCSVCaixa(), "text/csv;charset=utf-8"));
document.getElementById("btn-baixar-csv-fretes").addEventListener("click", () => baixarArquivo(`fretes-${dataHojeLocalISO()}.csv`, etapa5.exportarCSVFretes(), "text/csv;charset=utf-8"));

document.getElementById("btn-baixar-json").addEventListener("click", async () => {
  const snapMov = await getDocs(colMovimentacoes);
  const backup = {
    exportadoEm: new Date().toISOString(),
    ingredientes,
    movimentacoes_estoque: snapMov.docs.map((d) => ({ id: d.id, ...d.data() })),
    receitas: etapa2 ? etapa2.obterReceitasCalculadas().map((r) => r.receita) : [],
    pedidos: etapa3 ? etapa3.getPedidos() : [],
    caixa: etapa4 ? etapa4.getMovimentos() : [],
    fretes: etapa5 ? etapa5.getFretes() : []
  };
  baixarArquivo(`backup-atelier-${dataHojeLocalISO()}.json`, JSON.stringify(backup, null, 2), "application/json");
});

function atualizarNotificacoes() {
  if (!usuarioAtual) return;
  const pacote = montarPacoteNotificacoes({
    ingredientes,
    pedidos: etapa3 ? etapa3.getPedidos() : [],
    configNotif: lerConfigNotificacoes(),
    agora: new Date(),
    jaDisparadas: lerChavesDisparadas()
  });

  const badge = document.getElementById("badge-notif");
  if (badge) {
    badge.textContent = pacote.length;
    badge.classList.toggle("oculto", pacote.length === 0);
  }

  const lista = document.getElementById("lista-central-notificacoes");
  if (lista) {
    lista.innerHTML = pacote.length === 0
      ? "<p>Nenhuma notificação pendente no momento.</p>"
      : pacote.map((n) => `<div class="hist-item" style="border-left:4px solid ${n.nivel === "critico" ? "var(--danger)" : "var(--gold)"};"><span class="badge ${n.nivel === "critico" ? "badge-critico" : "badge-aviso"}">${n.categoria.toUpperCase()}</span><strong style="display:block;margin-top:4px;">${escapeHtml(n.titulo)}</strong><div>${escapeHtml(n.corpo)}</div></div>`).join("");
  }

  dispararNotificacoesNoAparelho(pacote).catch(console.warn);
}

document.getElementById("btn-notificacoes")?.addEventListener("click", () => {
  const cfg = lerConfigNotificacoes();
  document.getElementById("cfg-notif-validade").checked = cfg.validadeAtivo;
  document.getElementById("cfg-notif-estoque").checked = cfg.estoqueAtivo;
  document.getElementById("cfg-notif-entregas").checked = cfg.entregasAtivo;
  document.getElementById("cfg-notif-min-entrega").value = cfg.minutosAntesHoraEntrega;

  const perm = "Notification" in window ? Notification.permission : "unsupported";
  document.getElementById("notif-status-permissao").textContent =
    perm === "granted" ? "Notificações ativas no aparelho" : perm === "denied" ? "Bloqueadas nas configurações do navegador" : "Ative para receber avisos no celular";

  atualizarNotificacoes();
  document.getElementById("modal-notificacoes").showModal();
});

["cfg-notif-validade", "cfg-notif-estoque", "cfg-notif-entregas", "cfg-notif-min-entrega"].forEach((id) => {
  document.getElementById(id)?.addEventListener("change", () => {
    salvarConfigNotificacoes({
      validadeAtivo: document.getElementById("cfg-notif-validade").checked,
      estoqueAtivo: document.getElementById("cfg-notif-estoque").checked,
      entregasAtivo: document.getElementById("cfg-notif-entregas").checked,
      minutosAntesHoraEntrega: Number(document.getElementById("cfg-notif-min-entrega").value || 120)
    });
    atualizarNotificacoes();
  });
});

document.getElementById("btn-ativar-notif")?.addEventListener("click", async () => {
  if (!("Notification" in window)) return alert("Este navegador não suporta notificações.");
  const res = await Notification.requestPermission();
  document.getElementById("btn-notificacoes").click();
  if (res === "granted") atualizarNotificacoes();
});

document.getElementById("btn-testar-notif")?.addEventListener("click", async () => {
  if (!("Notification" in window) || Notification.permission !== "granted") return alert("Clique primeiro em 'Ativar' para liberar a permissão.");
  const reg = await navigator.serviceWorker?.ready;
  reg?.showNotification("🍰 Atelier Confeitaria", {
    body: "Exemplo: Entrega de hoje às 16:00 — Bolo Pistache (Ana).",
    vibrate: [200, 80, 200]
  });
});

setInterval(atualizarNotificacoes, 5 * 60 * 1000);

function navegarPorNotificacao(aba, filtro) {
  navegarParaAba(aba);
  if (aba === "ingredientes" && filtro) {
    const sel = document.getElementById("filtro-alerta");
    if (sel) {
      sel.value = filtro;
      renderizarTela();
    }
  }
}

navigator.serviceWorker?.addEventListener("message", (event) => {
  if (event.data?.tipo === "NAVEGAR_NOTIFICACAO") navegarPorNotificacao(event.data.aba, event.data.filtro);
});

const params = new URLSearchParams(window.location.search);
if (params.get("aba")) navegarPorNotificacao(params.get("aba"), params.get("filtro"));

atualizarIcones();
